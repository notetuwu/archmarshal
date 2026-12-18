// A Gemini project's quota list read into limits per model, and an OpenRouter key's credit from a stand-in.
use super::openrouter::{Credit, openrouter_at};
use super::quotas::{limit_for, read_quotas};
use crate::ai::fake::serve;
use crate::base::*;

#[test]
fn quotas_per_model_for_the_tier() {
    let bucket = |model: &str, n: Value| json!({ "dimensions": { "model": model }, "effectiveLimit": n });
    let metrics = vec![
        json!({ "metric": "generativelanguage.googleapis.com/generate_content_free_tier_requests", "consumerQuotaLimits": [
            { "unit": "1/d/{project}/{model}", "quotaBuckets": [bucket("gemini-2.5-flash", json!("250")), bucket("gemini-2.5-pro", json!(0))] },
            { "unit": "1/min/{project}/{model}", "quotaBuckets": [bucket("gemini-2.5-flash", json!(10))] }
        ] }),
        json!({ "metric": "x/generate_content_paid_tier_requests", "consumerQuotaLimits": [
            { "unit": "1/d/{project}/{model}", "quotaBuckets": [bucket("gemini-2.5-flash", json!(-1))] }
        ] }),
    ];
    let [day, minute] = read_quotas(&metrics, None);
    assert_eq!(limit_for(&day, "gemini-2.5-flash-preview-09-2025"), Some(Some(250.0)));
    assert_eq!(limit_for(&day, "gemini-2.5-pro"), Some(None), "none on this tier");
    assert_eq!(limit_for(&day, "gemma"), None, "not listed");
    assert_eq!(limit_for(&minute, "gemini-2.5-flash"), Some(Some(10.0)));
    let [paid, _] = read_quotas(&metrics, Some(true));
    assert_eq!(limit_for(&paid, "gemini-2.5-flash"), Some(Some(-1.0)));
}

#[test]
fn an_openrouter_keys_credit() {
    task::run(async {
        let (url, _s) = serve(Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                if req.header("authorization") != "Bearer good" {
                    return reply::json(401, &json!({}));
                }
                reply::json(
                    200,
                    &json!({ "data": { "usage": 1.5, "limit": 10, "limit_remaining": 8.5, "is_free_tier": false } }),
                )
            }) as Soon<Reply>
        }))
        .await;
        let c = openrouter_at(&url, "good").await;
        assert_eq!(js::json(&c), r#"{"used":1.5,"cap":10,"left":8.5,"freeTier":false}"#);
        assert!(matches!(openrouter_at(&url, "bad").await, Credit::Note { note } if note == "The key was refused."));
        let gone = openrouter_at("http://127.0.0.1:9", "good").await;
        assert!(matches!(gone, Credit::Note { note } if note == "OpenRouter couldn't be reached."));
    });
}
