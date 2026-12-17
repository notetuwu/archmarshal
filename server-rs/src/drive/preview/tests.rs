// The Drive sidebar's previews: a text file's first lines, a CSV as rows, binary as none, and the office files and zips
// read with the small zip reader — a docx's paragraphs with headings, an xlsx's first sheet with its shared strings, a
// pptx's first slide, a zip's entries. The office files are made here with the zip crate (stored and deflated both).
use super::build::build;
use crate::shared::drive::*;
use std::io::Write;
use zip::write::SimpleFileOptions;

pub fn make_zip(entries: &[(&str, &str)]) -> Vec<u8> {
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (i, (name, body)) in entries.iter().enumerate() {
        let how = if i % 2 == 0 { zip::CompressionMethod::Deflated } else { zip::CompressionMethod::Stored };
        let o = SimpleFileOptions::default().compression_method(how);
        if name.ends_with('/') {
            z.add_directory(*name, o).unwrap();
        } else {
            z.start_file(*name, o).unwrap();
            z.write_all(body.as_bytes()).unwrap();
        }
    }
    z.finish().unwrap().into_inner()
}

struct Dir(tempfile::TempDir);
impl Dir {
    fn file(&self, name: &str, body: &[u8]) -> String {
        let p = self.0.path().join(name);
        std::fs::write(&p, body).unwrap();
        p.to_string_lossy().into_owned()
    }
}
fn dir() -> Dir {
    Dir(tempfile::tempdir().unwrap())
}

#[test]
fn text_cut_at_sixty_lines() {
    let d = dir();
    let body = (0..100).map(|i| format!("line {i}")).collect::<Vec<_>>().join("\r\n");
    let DrivePreview::Text { text, more } = build(&d.file("long.log", body.as_bytes())).unwrap() else { panic!() };
    assert_eq!(text.split('\n').count(), 60);
    assert!(text.starts_with("line 0\nline 1"), "line ends made plain");
    assert!(more);
}

#[test]
fn unknown_ending_as_text_and_binary_as_none() {
    let d = dir();
    assert!(matches!(build(&d.file("NOTES", b"plain words\n")).unwrap(), DrivePreview::Text { .. }));
    assert_eq!(build(&d.file("blob.bin", &[0, 1, 2, 3, 255, 0, 9])).unwrap(), DrivePreview::None);
}

#[test]
fn csv_as_rows() {
    let d = dir();
    let r = build(&d.file("t.csv", b"name,note\nAnn,\"says \"\"hi\"\", twice\"\n")).unwrap();
    let rows = vec![vec!["name".to_string(), "note".into()], vec!["Ann".into(), "says \"hi\", twice".into()]];
    assert_eq!(r, DrivePreview::Table { rows, more: false, sheet: None });
    let DrivePreview::Table { rows, .. } = build(&d.file("s.csv", b"a;b\n1;2\n")).unwrap() else { panic!() };
    assert_eq!(rows, vec![vec!["a", "b"], vec!["1", "2"]]);
}

#[test]
fn docx_paragraphs_with_headings() {
    let d = dir();
    let xml = r#"<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Plan</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">First </w:t></w:r><w:r><w:t>step &amp; more</w:t></w:r></w:p><w:p></w:p></w:body></w:document>"#;
    let z = make_zip(&[("[Content_Types].xml", "<Types/>"), ("word/document.xml", xml)]);
    let blocks = vec![
        DocBlock { text: "Plan".into(), head: Some(true) },
        DocBlock { text: "First step & more".into(), head: None },
    ];
    assert_eq!(build(&d.file("plan.docx", &z)).unwrap(), DrivePreview::Doc { blocks, more: false });
}

#[test]
fn xlsx_first_sheet() {
    let d = dir();
    let z = make_zip(&[
        ("xl/workbook.xml", r#"<workbook><sheets><sheet name="Budget" sheetId="1"/></sheets></workbook>"#),
        ("xl/sharedStrings.xml", "<sst><si><t>Item</t></si><si><t>Rent</t></si></sst>"),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Cost</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2"><v>900</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    let rows = vec![vec!["Item".to_string(), "".into(), "Cost".into()], vec!["Rent".into(), "".into(), "900".into()]];
    let want = DrivePreview::Table { rows, more: false, sheet: Some("Budget".into()) };
    assert_eq!(build(&d.file("book.xlsx", &z)).unwrap(), want);
}

#[test]
fn pptx_first_slide() {
    let d = dir();
    let slide = |t: &str| {
        format!("<p:sld><a:p><a:r><a:t>{t}</a:t></a:r></a:p><a:p><a:r><a:t>Point one</a:t></a:r></a:p></p:sld>")
    };
    let (a, b) = (slide("Welcome"), slide("Next"));
    let z = make_zip(&[("ppt/slides/slide1.xml", &a), ("ppt/slides/slide2.xml", &b)]);
    let want = DrivePreview::Slide { title: "Welcome".into(), blocks: vec!["Point one".into()], slides: 2 };
    assert_eq!(build(&d.file("deck.pptx", &z)).unwrap(), want);
}

#[test]
fn zip_entries_and_a_broken_one() {
    let d = dir();
    let z = make_zip(&[("docs/", ""), ("docs/readme.txt", "hello")]);
    let entries = vec![
        ArchiveEntry { name: "docs".into(), dir: true, size: 0 },
        ArchiveEntry { name: "docs/readme.txt".into(), dir: false, size: 5 },
    ];
    assert_eq!(build(&d.file("a.zip", &z)).unwrap(), DrivePreview::Archive { entries, total: 2 });
    assert_eq!(build(&d.file("bad.zip", b"not a zip at all")).unwrap(), DrivePreview::None);
}

#[test]
fn crafted_xml_is_quick() {
    // (Opening tags with no closing one: one pass forward, never quadratic.)
    let xml = "<w:p>".repeat(200_000);
    let t = std::time::Instant::now();
    super::xml::doc_blocks(&xml, false);
    super::xml::text(&"<".repeat(100_000), "", &[]);
    assert!(t.elapsed().as_secs() < 2);
}
