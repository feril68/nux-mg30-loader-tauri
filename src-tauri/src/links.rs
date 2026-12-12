/// Only ordinary web links may be handed to the operating system. Blocking the
/// other schemes keeps a crafted link from launching a local handler.
fn is_allowed_link(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return false;
    }

    let lowercase = trimmed.to_ascii_lowercase();
    let rest = match lowercase
        .strip_prefix("https://")
        .or_else(|| lowercase.strip_prefix("http://"))
    {
        Some(rest) => rest,
        None => return false,
    };

    // A host is required: "https://" on its own is not a link.
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !host.is_empty() && host != "."
}

#[tauri::command]
pub fn open_external_link(url: String) -> Result<(), String> {
    if !is_allowed_link(&url) {
        return Err("Only http and https links can be opened.".to_string());
    }
    opener::open(url.trim()).map_err(|e| format!("Could not open the link: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_web_links() {
        assert!(is_allowed_link("https://aistudio.google.com/app/apikey"));
        assert!(is_allowed_link("http://127.0.0.1:11434/"));
        assert!(is_allowed_link("  https://example.com/docs  "));
        assert!(is_allowed_link("HTTPS://EXAMPLE.COM"));
    }

    #[test]
    fn refuses_other_schemes() {
        for url in [
            "javascript:alert(1)",
            "file:///C:/Windows/System32/cmd.exe",
            "data:text/html,<script>alert(1)</script>",
            "mailto:someone@example.com",
            "ftp://example.com",
            "chrome://settings",
        ] {
            assert!(!is_allowed_link(url), "{url} should be refused");
        }
    }

    #[test]
    fn refuses_empty_and_malformed_input() {
        assert!(!is_allowed_link(""));
        assert!(!is_allowed_link("   "));
        assert!(!is_allowed_link("https://example.com/a b"));
        assert!(!is_allowed_link("https://"));
    }
}
