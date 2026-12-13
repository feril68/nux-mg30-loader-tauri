/// The service name used in the OS credential store.
const SERVICE: &str = "mg30-tone-workbench";

/// Only credentials this app actually owns can be read or written.
const ALLOWED_ACCOUNTS: [&str; 2] = ["gemini-api-key", "deepseek-api-key"];

#[cfg(not(any(windows, target_os = "macos")))]
const UNSUPPORTED_PLATFORM: &str =
    "This platform has no supported system keychain; the API key is kept in local storage.";

fn is_allowed_account(account: &str) -> bool {
    ALLOWED_ACCOUNTS.contains(&account)
}

#[cfg(any(windows, target_os = "macos"))]
mod store {
    use super::{SERVICE, is_allowed_account};
    use keyring::Entry;

    fn entry(account: &str) -> Result<Entry, String> {
        if !is_allowed_account(account) {
            return Err(format!("Unknown credential \"{}\".", account));
        }
        Entry::new(SERVICE, account)
            .map_err(|e| format!("Could not open the credential store: {}", e))
    }

    pub fn get(account: &str) -> Result<Option<String>, String> {
        match entry(account)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(format!("Could not read the credential: {}", error)),
        }
    }

    pub fn set(account: &str, value: &str) -> Result<(), String> {
        entry(account)?
            .set_password(value)
            .map_err(|e| format!("Could not store the credential: {}", e))
    }

    pub fn delete(account: &str) -> Result<(), String> {
        match entry(account)?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(format!("Could not remove the credential: {}", error)),
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod store {
    use super::{UNSUPPORTED_PLATFORM, is_allowed_account};

    pub fn get(account: &str) -> Result<Option<String>, String> {
        if !is_allowed_account(account) {
            return Err(format!("Unknown credential \"{}\".", account));
        }
        Err(UNSUPPORTED_PLATFORM.to_string())
    }

    pub fn set(account: &str, _value: &str) -> Result<(), String> {
        if !is_allowed_account(account) {
            return Err(format!("Unknown credential \"{}\".", account));
        }
        Err(UNSUPPORTED_PLATFORM.to_string())
    }

    pub fn delete(account: &str) -> Result<(), String> {
        if !is_allowed_account(account) {
            return Err(format!("Unknown credential \"{}\".", account));
        }
        Err(UNSUPPORTED_PLATFORM.to_string())
    }
}

/// Reads a secret from the OS credential store. `None` means "not set yet".
#[tauri::command]
pub fn secret_get(account: String) -> Result<Option<String>, String> {
    store::get(&account)
}

#[tauri::command]
pub fn secret_set(account: String, value: String) -> Result<(), String> {
    store::set(&account, &value)
}

#[tauri::command]
pub fn secret_delete(account: String) -> Result<(), String> {
    store::delete(&account)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_the_accounts_the_app_owns() {
        assert!(is_allowed_account("gemini-api-key"));
        assert!(is_allowed_account("deepseek-api-key"));
    }

    #[test]
    fn refuses_unknown_accounts() {
        assert!(!is_allowed_account("github-token"));
        assert!(!is_allowed_account(""));
        assert!(!is_allowed_account("GEMINI-API-KEY"));
    }

    #[test]
    fn every_command_refuses_an_unknown_account() {
        for error in [
            secret_get("github-token".into()).unwrap_err(),
            secret_set("github-token".into(), "value".into()).unwrap_err(),
            secret_delete("github-token".into()).unwrap_err(),
        ] {
            assert!(error.contains("Unknown credential"), "{error}");
        }
    }

    /// `keyring` silently substitutes an in-memory mock store when no platform
    /// store feature is enabled, and that mock accepts writes then loses them on
    /// exit. A silent no-op keychain is worse than none, so fail loudly instead.
    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn a_persistent_credential_store_is_compiled_in() {
        use keyring::credential::CredentialPersistence;

        let persistence = keyring::default::default_credential_builder().persistence();
        let persists_until_deleted = matches!(persistence, CredentialPersistence::UntilDelete);

        assert!(
            persists_until_deleted,
            "the system keychain is not compiled in, so keys would be lost on exit; \
             enable the windows-native (or apple-native) feature on the keyring dependency"
        );
    }
}
