pub fn component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                encoded.push(byte as char);
            }
            _ => {
                encoded.push('%');
                encoded.push_str(&format!("{byte:02X}"));
            }
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::component;

    #[test]
    fn encodes_control_chars_and_separators() {
        assert_eq!(
            component("project id&status=open?x=1/path"),
            "project%20id%26status%3Dopen%3Fx%3D1%2Fpath"
        );
    }

    #[test]
    fn leaves_unreserved_chars_readable() {
        assert_eq!(component("abc-XYZ_123.~"), "abc-XYZ_123.~");
    }
}
