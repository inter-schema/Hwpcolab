//! Pure-Rust replacements for the legacy Python HWPX tooling scripts:
//! - `validate.py` -> [`validate_hwpx_detailed`]
//! - `unpack.py`   -> [`unpack_hwpx_to_dir`]
//! - `pack.py`     -> [`pack_dir_to_hwpx`]

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use quick_xml::events::Event;
use quick_xml::{Reader, Writer, XmlVersion};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::error::HwpxError;
use crate::package::is_valid_hwpx_package;
use crate::xml_util::sync_sec_count;

const HWPX_MIMETYPE: &str = "application/hwp+zip";
const REQUIRED_ENTRIES: &[&str] = &[
    "mimetype",
    "Contents/content.hpf",
    "Contents/header.xml",
    "Contents/section0.xml",
];

/// Detailed HWPX structural validator (replaces `resources/claw-hwp/scripts/validate.py`).
///
/// Verifies:
/// 1. Valid ZIP container with `mimetype` (`application/hwp+zip`) stored uncompressed at offset 0.
/// 2. Presence of required OWPML entries (`mimetype`, `Contents/content.hpf`, `Contents/header.xml`, `Contents/section0.xml`).
/// 3. Well-formed XML syntax for every `.xml` and `.hpf` entry.
/// 4. Consistency between `Contents/header.xml` `secCnt` attribute and actual `Contents/sectionN.xml` files.
/// 5. Consistency between `Contents/content.hpf` manifest `<opf:item href="..."/>` and archive entries.
pub fn validate_hwpx_detailed(bytes: &[u8]) -> Result<(), Vec<String>> {
    let mut errors = Vec::new();

    if !is_valid_hwpx_package(bytes) {
        errors.push(
            "Invalid OWPML HWPX ZIP envelope (mimetype must be entry #0, STORED, 'application/hwp+zip')"
                .to_string(),
        );
    }

    let cursor = Cursor::new(bytes);
    let mut archive = match ZipArchive::new(cursor) {
        Ok(a) => a,
        Err(e) => {
            errors.push(format!("Not a valid ZIP archive: {e}"));
            return Err(errors);
        }
    };

    let mut entries: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for idx in 0..archive.len() {
        match archive.by_index(idx) {
            Ok(mut file) => {
                let name = file.name().to_string();
                let mut data = Vec::with_capacity(file.size() as usize);
                if let Err(e) = file.read_to_end(&mut data) {
                    errors.push(format!("Corrupt entry '{name}': {e}"));
                } else {
                    entries.insert(name, data);
                }
            }
            Err(e) => errors.push(format!("Failed reading archive entry #{idx}: {e}")),
        }
    }

    for &req in REQUIRED_ENTRIES {
        if !entries.contains_key(req) {
            errors.push(format!("Missing required file: {req}"));
        }
    }

    let mut section_count = 0usize;
    for (name, data) in &entries {
        if is_section_xml_name(name) {
            section_count += 1;
        }
        if name.ends_with(".xml") || name.ends_with(".hpf") {
            match std::str::from_utf8(data) {
                Ok(xml_str) => {
                    if let Err(xml_err) = verify_xml_well_formed(xml_str) {
                        errors.push(format!("Malformed XML in {name}: {xml_err}"));
                    }
                }
                Err(utf8_err) => {
                    errors.push(format!("Invalid UTF-8 in XML part {name}: {utf8_err}"));
                }
            }
        }
    }

    // Cross-check header.xml secCnt vs actual sectionN.xml files
    if let Some(header_bytes) = entries.get("Contents/header.xml") {
        if let Ok(header_xml) = std::str::from_utf8(header_bytes) {
            if let Some(declared) = extract_sec_cnt_attr(header_xml) {
                if declared != section_count {
                    errors.push(format!(
                        "header.xml secCnt={declared} does not match actual section count ({section_count})"
                    ));
                }
            }
        }
    }

    // Cross-check content.hpf manifest hrefs exist in archive
    if let Some(hpf_bytes) = entries.get("Contents/content.hpf") {
        if let Ok(hpf_xml) = std::str::from_utf8(hpf_bytes) {
            for href in extract_manifest_hrefs(hpf_xml) {
                if !href.is_empty() && !entries.contains_key(&href) {
                    errors.push(format!(
                        "content.hpf manifest references '{href}' which is not in the archive"
                    ));
                }
            }
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

/// Unpack an HWPX byte buffer into `output_dir`, optionally pretty-printing `.xml` and `.hpf`
/// entries with 2-space indentation (replaces `resources/claw-hwp/scripts/unpack.py`).
pub fn unpack_hwpx_to_dir(
    hwpx_bytes: &[u8],
    output_dir: &Path,
    pretty_xml: bool,
) -> Result<usize, HwpxError> {
    let cursor = Cursor::new(hwpx_bytes);
    let mut archive = ZipArchive::new(cursor)?;
    fs::create_dir_all(output_dir)?;

    let mut count = 0usize;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        if entry.is_dir() {
            continue;
        }
        let rel_name = entry.name().to_string();
        let target_path = output_dir.join(&rel_name);
        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut data = Vec::with_capacity(entry.size() as usize);
        entry.read_to_end(&mut data)?;

        let out_bytes = if pretty_xml && (rel_name.ends_with(".xml") || rel_name.ends_with(".hpf"))
        {
            match std::str::from_utf8(&data) {
                Ok(xml_str) => pretty_format_xml(xml_str)
                    .map(|s| s.into_bytes())
                    .unwrap_or(data),
                Err(_) => data,
            }
        } else {
            data
        };

        fs::write(&target_path, out_bytes)?;
        count += 1;
    }

    Ok(count)
}

/// Repack an unpacked directory into HWPX archive bytes (replaces `resources/claw-hwp/scripts/pack.py`).
///
/// - Writes `mimetype` as the very first ZIP entry with `CompressionMethod::Stored`.
/// - Automatically reconciles `secCnt` in `Contents/header.xml` and prunes dangling
///   manifest/spine references in `Contents/content.hpf`.
pub fn pack_dir_to_hwpx(input_dir: &Path) -> Result<Vec<u8>, HwpxError> {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    collect_files_recursive(input_dir, input_dir, &mut files)?;

    let Some(mime_bytes) = files.get("mimetype") else {
        return Err(HwpxError::InvalidPackage(
            "Missing 'mimetype' file in unpacked HWPX directory".to_string(),
        ));
    };
    let mime_text = std::str::from_utf8(mime_bytes)
        .unwrap_or_default()
        .trim();
    if mime_text != HWPX_MIMETYPE {
        return Err(HwpxError::InvalidPackage(format!(
            "Invalid mimetype '{mime_text}' (expected '{HWPX_MIMETYPE}')"
        )));
    }

    let existing_paths: HashSet<String> = files.keys().cloned().collect();
    let section_count = existing_paths
        .iter()
        .filter(|name| is_section_xml_name(name))
        .count();

    // Sync Contents/header.xml secCnt attribute
    if let Some(header_bytes) = files.get("Contents/header.xml").cloned() {
        if let Ok(header_str) = std::str::from_utf8(&header_bytes) {
            let synced = sync_header_sec_cnt(header_str, section_count);
            files.insert("Contents/header.xml".to_string(), synced.into_bytes());
        }
    }

    // Sync Contents/content.hpf dangling manifest items & itemrefs
    if let Some(hpf_bytes) = files.get("Contents/content.hpf").cloned() {
        if let Ok(hpf_str) = std::str::from_utf8(&hpf_bytes) {
            let synced = prune_dangling_hpf_items(hpf_str, &existing_paths);
            files.insert("Contents/content.hpf".to_string(), synced.into_bytes());
        }
    }

    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    writer.start_file("mimetype", stored)?;
    writer.write_all(HWPX_MIMETYPE.as_bytes())?;

    for (rel_path, data) in &files {
        if rel_path == "mimetype" {
            continue;
        }
        writer.start_file(rel_path, deflated)?;
        writer.write_all(data)?;
    }

    Ok(writer.finish()?.into_inner())
}

fn collect_files_recursive(
    root: &Path,
    current: &Path,
    out: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), HwpxError> {
    for entry in fs::read_dir(current)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            collect_files_recursive(root, &path, out)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|e| HwpxError::InvalidPackage(e.to_string()))?;
            let rel_posix = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            out.insert(rel_posix, fs::read(&path)?);
        }
    }
    Ok(())
}

fn is_section_xml_name(name: &str) -> bool {
    let Some(num) = name
        .strip_prefix("Contents/section")
        .and_then(|s| s.strip_suffix(".xml"))
    else {
        return false;
    };
    !num.is_empty() && num.bytes().all(|b| b.is_ascii_digit())
}

fn verify_xml_well_formed(xml: &str) -> Result<(), String> {
    let mut reader = Reader::from_str(xml);
    let mut stack: Vec<String> = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                stack.push(e.name().as_ref().to_string());
            }
            Ok(Event::End(e)) => {
                let end_name = e.name().as_ref().to_string();
                match stack.pop() {
                    Some(open_name) if open_name == end_name => {}
                    Some(open_name) => {
                        return Err(format!(
                            "mismatched closing tag </{end_name}> for <{open_name}>"
                        ));
                    }
                    None => {
                        return Err(format!("unexpected closing tag </{end_name}>"));
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(e.to_string()),
            _ => {}
        }
    }
    if let Some(unclosed) = stack.pop() {
        return Err(format!("unclosed tag <{unclosed}>"));
    }
    Ok(())
}

fn extract_sec_cnt_attr(header_xml: &str) -> Option<usize> {
    let mut reader = Reader::from_str(header_xml);
    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref() == "secCnt" {
                        if let Ok(val) = attr.normalized_value(XmlVersion::default()) {
                            if let Ok(n) = val.parse::<usize>() {
                                return Some(n);
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    None
}

fn extract_manifest_hrefs(hpf_xml: &str) -> Vec<String> {
    let mut hrefs = Vec::new();
    let mut reader = Reader::from_str(hpf_xml);
    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                let tag = e.name();
                let tag_name = tag.as_ref();
                if tag_name == "item" || tag_name.ends_with(":item") {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref() == "href" {
                            if let Ok(val) = attr.normalized_value(XmlVersion::default()) {
                                hrefs.push(val.into_owned());
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
    hrefs
}

fn sync_header_sec_cnt(header_xml: &str, section_count: usize) -> String {
    if section_count == 0 {
        return header_xml.to_string();
    }
    sync_sec_count(header_xml, section_count).unwrap_or_else(|_| header_xml.to_string())
}

fn prune_dangling_hpf_items(hpf_xml: &str, existing_paths: &HashSet<String>) -> String {
    let mut removed_ids: HashSet<String> = HashSet::new();
    let mut kept_lines: Vec<String> = Vec::new();

    for line in hpf_xml.lines() {
        let trimmed = line.trim();
        if trimmed.contains("<opf:item ") || trimmed.contains("<item ") {
            if let Some(href) = extract_attr_from_tag(trimmed, "href") {
                if !href.is_empty() && !existing_paths.contains(&href) {
                    if let Some(id) = extract_attr_from_tag(trimmed, "id") {
                        removed_ids.insert(id);
                    }
                    continue;
                }
            }
        }
        kept_lines.push(line.to_string());
    }

    if removed_ids.is_empty() {
        return hpf_xml.to_string();
    }

    kept_lines
        .into_iter()
        .filter(|line| {
            let trimmed = line.trim();
            if trimmed.contains("itemref") {
                if let Some(idref) = extract_attr_from_tag(trimmed, "idref") {
                    if removed_ids.contains(&idref) {
                        return false;
                    }
                }
            }
            true
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn extract_attr_from_tag(tag_line: &str, attr_name: &str) -> Option<String> {
    let mut reader = Reader::from_str(tag_line);
    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                for attr in e.attributes().flatten() {
                    if attr.key.as_ref() == attr_name {
                        if let Ok(val) = attr.normalized_value(XmlVersion::default()) {
                            return Some(val.into_owned());
                        }
                    }
                }
                return None;
            }
            Ok(Event::Eof) | Err(_) => return None,
            _ => {}
        }
    }
}

fn pretty_format_xml(xml: &str) -> Result<String, HwpxError> {
    let mut reader = Reader::from_str(xml);
    let mut writer = Writer::new_with_indent(Vec::new(), b' ', 2);

    loop {
        match reader.read_event()? {
            Event::Eof => break,
            event => {
                writer.write_event(event)?;
            }
        }
    }

    Ok(String::from_utf8(writer.into_inner())?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::BLANK_HWPX_TEMPLATE;

    #[test]
    fn blank_template_passes_detailed_validation_and_roundtrips_unpack_pack() {
        validate_hwpx_detailed(BLANK_HWPX_TEMPLATE).expect("blank.hwpx must validate");

        let tmp = tempfile::tempdir().expect("tempdir");
        let count = unpack_hwpx_to_dir(BLANK_HWPX_TEMPLATE, tmp.path(), false)
            .expect("unpack blank.hwpx");
        assert!(count >= 4);

        let repacked = pack_dir_to_hwpx(tmp.path()).expect("pack blank.hwpx");
        validate_hwpx_detailed(&repacked).expect("repacked hwpx must validate");
    }
}
