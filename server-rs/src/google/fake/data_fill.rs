// The made-up emails the mailbox starts with (data only).
use super::data::{Fake, ME, New, day};

const STEAM: &str = "Steam <noreply@steampowered.com>";
const ANNA: &str = "Anna Berger <anna.berger@example.org>";
const BEN: &str = "Ben Ortiz <ben.ortiz@example.net>";

pub fn filled() -> Fake {
    let mut f = Fake::new();
    let f = &mut f;
    let receipt = |f: &mut Fake, game: &str, item: &str, price: &str, date: &str, labels: &[&str]| {
        let text = format!(
            "Hello,\n\nThank you for your recent purchase on Steam.\n\n{game}: {item}\nTotal: {price}\nPayment method: PayPal\nDate issued: {date}\n\nThe Steam Team"
        );
        f.add(New {
            from: STEAM,
            subject: "Thank you for your Steam purchase!",
            date: day(date),
            category: Some("purchases"),
            labels,
            text: &text,
            ..New::default()
        });
    };
    // Purchases: Warframe three times this year and once last year, and one other game.
    receipt(f, "Warframe", "75 Platinum", "4,99€", "2026-11-20", &["INBOX", "UNREAD", "Label_1"]);
    receipt(f, "Warframe", "Prime Access: Gauss Prime Pack", "89,99€", "2026-08-02", &["INBOX", "Label_1"]);
    receipt(f, "Hades II", "Hades II", "29,99€", "2026-05-05", &["INBOX", "Label_1"]);
    receipt(f, "Warframe", "370 Platinum", "19,99€", "2026-03-14", &["INBOX", "Label_1"]);
    receipt(f, "Warframe", "170 Platinum", "9,99€", "2025-06-10", &["INBOX", "Label_1"]);
    f.add(New {
        from: STEAM,
        subject: "Baldur's Gate 3 from your wishlist is on sale!",
        date: day("2026-12-01"),
        category: Some("promotions"),
        text: "An item on your Steam wishlist is on sale: Baldur's Gate 3, -40%, until 15 December.",
        ..New::default()
    });
    f.add(New { from: "Steam Support <support@steampowered.com>", subject: "Your Steam account: new sign-in", date: day("2026-04-22"), text: "We noticed a new sign-in to your Steam account from a new device. If this was you, there's nothing to do.", ..New::default() });

    // A conversation of three: Anna asks, the person answers, Anna answers back (unread).
    let a1 = f.add(New {
        from: ANNA,
        subject: "Dinner on Friday?",
        date: day("2026-12-09"),
        text: "Hi! Would you like to come over for dinner on Friday? Around 7. Ben is coming too.\n\nAnna",
        ..New::default()
    });
    f.add(New {
        thread: Some(a1.thread_id.clone()),
        from: ME,
        to: ANNA,
        subject: "Re: Dinner on Friday?",
        date: day("2026-12-09") + 3_600_000,
        labels: &["SENT"],
        text: "Hi Anna, I'd love to! Shall I bring dessert?\n\nYou",
        ..New::default()
    });
    f.add(New {
        thread: Some(a1.thread_id),
        from: ANNA,
        subject: "Re: Dinner on Friday?",
        date: day("2026-12-10"),
        labels: &["INBOX", "UNREAD"],
        text: "Dessert would be lovely. See you Friday at 7!\n\nAnna",
        ..New::default()
    });

    // Newsletters.
    f.add(New { from: "Figma <news@figma.example>", subject: "What's new in Figma: December", date: day("2026-12-11"), category: Some("promotions"), labels: &["INBOX", "UNREAD"], text: "Dev Mode gets faster, and variables come to prototypes. Read the full update on our blog. Unsubscribe any time.", ..New::default() });
    f.add(New {
        from: "The Verge <newsletter@verge.example>",
        subject: "Verge Weekly: the year in gadgets",
        date: day("2026-12-12"),
        category: Some("promotions"),
        labels: &["INBOX", "UNREAD"],
        text: "This week: the year in gadgets, the best phones of 2026, and a look at what's coming. Unsubscribe.",
        ..New::default()
    });
    f.add(New {
        from: "Duolingo <hello@duolingo.example>",
        subject: "Your weekly progress",
        date: day("2026-12-07"),
        category: Some("promotions"),
        text: "You practised 5 days this week and earned 1,240 XP. Keep your streak going!",
        ..New::default()
    });
    f.add(New {
        from: "Figma <news@figma.example>",
        subject: "What's new in Figma: November",
        date: day("2026-11-10"),
        category: Some("promotions"),
        text: "Slides are here, and grids got better. Unsubscribe any time.",
        ..New::default()
    });

    // A booking with a ticket, an invoice, a note from the landlord, photos from a friend and the answer to them.
    f.add(New { from: "Deutsche Bahn <buchungsbestaetigung@bahn.example>", subject: "Deine Buchungsbestätigung: Berlin – München, 18.12.2026", date: day("2026-10-02"), labels: &["INBOX", "Label_2"], text: "Vielen Dank für Ihre Buchung. Hinfahrt am 18.12.2026, 08:34 ab Berlin Hbf, Wagen 7, Platz 45. Ihr Ticket finden Sie im Anhang.", files: &[("Ticket_Berlin_Muenchen.pdf", "application/pdf")], ..New::default() });
    f.add(New {
        from: "Hosting Co Billing <billing@hosting.example>",
        subject: "Your invoice for December",
        date: day("2026-12-02"),
        labels: &["INBOX", "Label_1"],
        text: "Your invoice INV-2026-1207 for 12,00€ is attached. It will be charged to your card on 5 December.",
        files: &[("INV-2026-1207.pdf", "application/pdf")],
        ..New::default()
    });
    f.add(New { from: "Thomas Wagner <t.wagner@hausverwaltung.example>", subject: "Heizung im Dezember", date: day("2026-11-28"), text: "Guten Tag, am 3. Dezember wird zwischen 9 und 12 Uhr die Heizung gewartet. Bitte sorgen Sie dafür, dass die Heizkörper zugänglich sind. Mit freundlichen Grüßen, Thomas Wagner", ..New::default() });
    let b1 = f.add(New {
        from: BEN,
        subject: "Photos from the trip",
        date: day("2026-09-15"),
        text: "Here are the photos from the lake! The one with the boat is my favourite.\n\nBen",
        files: &[("lake-1.jpg", "image/jpeg"), ("lake-2.jpg", "image/jpeg")],
        ..New::default()
    });
    f.add(New {
        thread: Some(b1.thread_id),
        from: ME,
        to: BEN,
        subject: "Re: Photos from the trip",
        date: day("2026-09-16"),
        labels: &["SENT"],
        text: "These are great, thank you! The boat one is going on my wall.\n\nYou",
        ..New::default()
    });
    f.add(New {
        from: "GitHub <noreply@github.example>",
        subject: "[archmarshal] A new release is out",
        date: day("2026-12-05"),
        text: "A new release was published. See what's new on the releases page.",
        ..New::default()
    });
    f.add(New {
        from: "GitHub <noreply@github.example>",
        subject: "Your security alert digest",
        date: day("2026-11-30"),
        text: "1 dependency of yours has a known issue. Update it to the latest version.",
        ..New::default()
    });
    f.add(New {
        from: "Mia Chen <mia.chen@example.com>",
        subject: "Book club: next meeting",
        date: day("2026-11-18"),
        text: "Next book club is on 4 January. We're reading The Left Hand of Darkness. Who's hosting?",
        ..New::default()
    });
    f.add(New {
        from: "Paket Service <info@paket.example>",
        subject: "Ihr Paket kommt heute",
        date: day("2026-12-12"),
        labels: &["INBOX", "UNREAD"],
        text: "Ihr Paket wird heute zwischen 14 und 18 Uhr zugestellt.",
        ..New::default()
    });
    f.add(New {
        from: "Old Friend <old.friend@example.org>",
        subject: "Long time no see",
        date: day("2025-02-03"),
        text: "Hey, how have you been? We should catch up some time.",
        ..New::default()
    });
    f.add(New {
        from: "Spammy <win@prize.example>",
        subject: "You have won!",
        date: day("2026-12-08"),
        labels: &["SPAM"],
        text: "Click here to claim your prize.",
        ..New::default()
    });
    std::mem::take(f)
}
