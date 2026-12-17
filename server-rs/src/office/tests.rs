// A model's answer read as rooms (tests/office.test.ts; the rest of that test is shared::office's and the page's).
use super::rooms_in;

#[test]
fn an_answer_in_a_fence() {
    let said = "Here:\n```json\n{\"rooms\":[{\"name\":\"Trips\",\"kind\":\"maps\",\"colour\":\"teal\",\"words\":[\"day\"]}]}\n```";
    let names: Vec<String> = rooms_in(said).unwrap().into_iter().map(|r| r.name).collect();
    assert_eq!(names, ["Trips"]);
}
#[test]
fn no_rooms_needed() {
    assert_eq!(rooms_in("{\"rooms\":[]}"), Some(Vec::new()));
}
#[test]
fn not_an_answer() {
    assert_eq!(rooms_in("I can't do that {sorry}"), None);
    assert_eq!(rooms_in("} nothing {"), None);
}
