//! Explicit, read-only model discovery. Credentials never leave the backend response boundary.
use super::store::{KeyChange, ProviderAuth};
use crate::commands::statusline::Cli;
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ListProviderModels {
    pub cli: Cli,
    pub id: Option<String>,
    pub revision: Option<u32>,
    pub base_url: String,
    pub auth: ProviderAuth,
    pub key: KeyChange,
}

#[derive(Debug, PartialEq, Eq, Serialize, Type)]
pub struct ProviderModel {
    pub id: String,
    pub name: String,
}

#[derive(Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ModelDiscoveryError {
    // Keep the IPC error schema identical on all targets.
    #[cfg_attr(windows, allow(dead_code))]
    UnsupportedPlatform,
    InvalidConnection,
    InvalidKey,
    MissingKey,
    StaleProvider,
    Storage,
    Network,
    Timeout,
    InvalidResponse,
    LimitExceeded,
    Http {
        status: u16,
    },
}

#[cfg(windows)]
pub(crate) use windows::{fetch, prepare};

#[cfg(windows)]
mod windows {
    use super::*;
    use crate::providers::{store, Locations};
    use reqwest::{header, Client, Url};
    use std::{
        collections::HashSet,
        time::{Duration, Instant},
    };

    type Result<T> = std::result::Result<T, ModelDiscoveryError>;

    pub(crate) struct PreparedModels {
        cli: Cli,
        url: Url,
        headers: header::HeaderMap,
    }

    // Called while holding CONFIG_LOCK; networking starts only after it is released.
    pub(crate) fn prepare(loc: &Locations, request: ListProviderModels) -> Result<PreparedModels> {
        store::validate_base_url(&request.base_url, request.cli)
            .map_err(|_| ModelDiscoveryError::InvalidConnection)?;
        if request.cli != Cli::Claude && request.auth != ProviderAuth::Bearer {
            return Err(ModelDiscoveryError::InvalidConnection);
        }
        let catalog = store::load(loc).map_err(|_| ModelDiscoveryError::Storage)?;
        let original = request
            .id
            .as_ref()
            .map(|id| {
                catalog
                    .providers
                    .iter()
                    .find(|provider| &provider.id == id)
                    .ok_or(ModelDiscoveryError::StaleProvider)
            })
            .transpose()?;
        if original.map(|provider| provider.revision) != request.revision {
            return Err(ModelDiscoveryError::StaleProvider);
        }
        let key = store::resolve_key(
            request.key,
            original.and_then(|provider| provider.key.as_deref()),
        )
        .map_err(|_| ModelDiscoveryError::InvalidKey)?
        .ok_or(ModelDiscoveryError::MissingKey)?;
        let url = endpoint(request.cli, &request.base_url)?;
        let (name, value) = match (request.cli, request.auth) {
            (Cli::Agy, _) => ("x-goog-api-key", key),
            (Cli::Claude, ProviderAuth::ApiKey) => ("x-api-key", key),
            _ => ("authorization", format!("Bearer {key}")),
        };
        let mut value =
            header::HeaderValue::from_str(&value).map_err(|_| ModelDiscoveryError::InvalidKey)?;
        value.set_sensitive(true);
        let mut headers = header::HeaderMap::new();
        headers.insert(name, value);
        headers.insert(
            header::ACCEPT,
            header::HeaderValue::from_static("application/json"),
        );
        if request.cli == Cli::Claude {
            headers.insert(
                "anthropic-version",
                header::HeaderValue::from_static("2026-10-21"),
            );
        }
        Ok(PreparedModels {
            cli: request.cli,
            url,
            headers,
        })
    }

    fn endpoint(cli: Cli, base: &str) -> Result<Url> {
        let mut url = Url::parse(if base.is_empty() {
            "https://generativelanguage.googleapis.com"
        } else {
            base
        })
        .map_err(|_| ModelDiscoveryError::InvalidConnection)?;
        let path = url.path().trim_end_matches('/');
        let version = path.rsplit('/').next().unwrap_or_default();
        let suffix = match cli {
            Cli::Agy if !matches!(version, "v1" | "v1beta" | "v1alpha") => "/v1beta/models",
            Cli::Claude if version != "v1" => "/v1/models",
            _ => "/models",
        };
        url.set_path(&format!("{path}{suffix}"));
        Ok(url)
    }

    struct Limits {
        timeout: Duration,
        bytes: usize,
        pages: usize,
        models: usize,
    }

    const LIMITS: Limits = Limits {
        timeout: Duration::from_secs(20),
        bytes: 2 * 1024 * 1024,
        pages: 20,
        models: 5000,
    };

    pub(crate) async fn fetch(request: PreparedModels) -> Result<Vec<ProviderModel>> {
        fetch_with_limits(request, LIMITS).await
    }

    async fn fetch_with_limits(
        request: PreparedModels,
        limits: Limits,
    ) -> Result<Vec<ProviderModel>> {
        let deadline = Instant::now() + limits.timeout;
        let client = Client::builder()
            .use_native_tls()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(5));
        // Local HTTP fixtures must not traverse the developer machine's proxy.
        #[cfg(test)]
        let client = client.no_proxy();
        let client = client.build().map_err(|_| ModelDiscoveryError::Network)?;
        let mut models = Vec::new();
        let mut ids = HashSet::new();
        let mut cursors = HashSet::new();
        let mut cursor: Option<String> = None;
        let mut total_bytes = 0;
        let mut total_models = 0;
        for _ in 0..limits.pages {
            let mut url = request.url.clone();
            match request.cli {
                Cli::Agy => {
                    url.query_pairs_mut().append_pair("pageSize", "1000");
                    if let Some(cursor) = &cursor {
                        url.query_pairs_mut().append_pair("pageToken", cursor);
                    }
                }
                Cli::Claude => {
                    url.query_pairs_mut().append_pair("limit", "1000");
                    if let Some(cursor) = &cursor {
                        url.query_pairs_mut().append_pair("after_id", cursor);
                    }
                }
                Cli::Codex => {}
            }
            let remaining = deadline
                .checked_duration_since(Instant::now())
                .filter(|duration| !duration.is_zero())
                .ok_or(ModelDiscoveryError::Timeout)?;
            let mut response = client
                .get(url)
                .headers(request.headers.clone())
                .timeout(remaining)
                .send()
                .await
                .map_err(network_error)?;
            if !response.status().is_success() {
                return Err(ModelDiscoveryError::Http {
                    status: response.status().as_u16(),
                });
            }
            if response
                .content_length()
                .is_some_and(|size| size > (limits.bytes - total_bytes) as u64)
            {
                return Err(ModelDiscoveryError::LimitExceeded);
            }
            let mut body = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(network_error)? {
                total_bytes += chunk.len();
                if total_bytes > limits.bytes {
                    return Err(ModelDiscoveryError::LimitExceeded);
                }
                body.extend_from_slice(&chunk);
            }
            let (page, next, count) = parse_page(request.cli, &body)?;
            total_models += count;
            if total_models > limits.models {
                return Err(ModelDiscoveryError::LimitExceeded);
            }
            for model in page {
                if model.id.is_empty()
                    || model.id.len() > 256
                    || model.id.trim() != model.id
                    || model.id.chars().any(char::is_control)
                    || model.name.len() > 512
                    || model.name.chars().any(char::is_control)
                {
                    return Err(ModelDiscoveryError::InvalidResponse);
                }
                if ids.insert(model.id.clone()) {
                    models.push(model);
                }
            }
            if Instant::now() >= deadline {
                return Err(ModelDiscoveryError::Timeout);
            }
            let Some(next) = next else {
                return Ok(models);
            };
            if next.is_empty() || !cursors.insert(next.clone()) {
                return Err(ModelDiscoveryError::InvalidResponse);
            }
            cursor = Some(next);
        }
        Err(ModelDiscoveryError::LimitExceeded)
    }

    fn network_error(error: reqwest::Error) -> ModelDiscoveryError {
        if error.is_timeout() {
            ModelDiscoveryError::Timeout
        } else {
            ModelDiscoveryError::Network
        }
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GeminiPage {
        models: Vec<GeminiModel>,
        next_page_token: Option<String>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GeminiModel {
        name: String,
        display_name: Option<String>,
        supported_generation_methods: Option<Vec<String>>,
    }
    #[derive(Deserialize)]
    struct ClaudePage {
        data: Vec<ClaudeModel>,
        has_more: bool,
        last_id: Option<String>,
    }
    #[derive(Deserialize)]
    struct ClaudeModel {
        id: String,
        display_name: Option<String>,
    }
    #[derive(Deserialize)]
    struct OpenAiPage {
        data: Vec<OpenAiModel>,
    }
    #[derive(Deserialize)]
    struct OpenAiModel {
        id: String,
    }

    fn parse_page(cli: Cli, body: &[u8]) -> Result<(Vec<ProviderModel>, Option<String>, usize)> {
        match cli {
            Cli::Agy => {
                let page: GeminiPage = serde_json::from_slice(body)
                    .map_err(|_| ModelDiscoveryError::InvalidResponse)?;
                let count = page.models.len();
                let models = page
                    .models
                    .into_iter()
                    .filter(|model| {
                        model
                            .supported_generation_methods
                            .as_ref()
                            .is_none_or(|methods| {
                                methods.iter().any(|method| method == "generateContent")
                            })
                    })
                    .map(|model| {
                        let id = model
                            .name
                            .strip_prefix("models/")
                            .unwrap_or(&model.name)
                            .to_owned();
                        ProviderModel {
                            name: model.display_name.unwrap_or_else(|| id.clone()),
                            id,
                        }
                    })
                    .collect();
                Ok((
                    models,
                    page.next_page_token.filter(|token| !token.is_empty()),
                    count,
                ))
            }
            Cli::Claude => {
                let page: ClaudePage = serde_json::from_slice(body)
                    .map_err(|_| ModelDiscoveryError::InvalidResponse)?;
                let next = if page.has_more {
                    Some(page.last_id.ok_or(ModelDiscoveryError::InvalidResponse)?)
                } else {
                    None
                };
                let count = page.data.len();
                Ok((
                    page.data
                        .into_iter()
                        .map(|model| ProviderModel {
                            name: model.display_name.unwrap_or_else(|| model.id.clone()),
                            id: model.id,
                        })
                        .collect(),
                    next,
                    count,
                ))
            }
            Cli::Codex => {
                let page: OpenAiPage = serde_json::from_slice(body)
                    .map_err(|_| ModelDiscoveryError::InvalidResponse)?;
                let count = page.data.len();
                Ok((
                    page.data
                        .into_iter()
                        .map(|model| ProviderModel {
                            name: model.id.clone(),
                            id: model.id,
                        })
                        .collect(),
                    None,
                    count,
                ))
            }
        }
    }

    #[cfg(test)]
    #[path = "tests.rs"]
    mod tests;
}
