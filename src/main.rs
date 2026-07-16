use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::{Json, Router, extract::State, http::StatusCode, routing::get};
use serde::Serialize;
use tokio::sync::RwLock;
use tower_http::services::{ServeDir, ServeFile};

const REPO_CACHE_TTL: Duration = Duration::from_secs(600);

#[derive(Serialize, Clone)]
struct Repo {
    name: String,
    url: String,
    description: Option<String>,
    stars: u64,
    language: Option<String>,
    language_color: Option<String>,
    pushed_at: String,
}

#[derive(Serialize, Clone)]
struct RepoResponse {
    user: String,
    repos: Vec<Repo>,
    fetched_at_unix: u64,
}

struct AppState {
    github_token: Option<String>,
    repo_cache: RwLock<Option<(Instant, RepoResponse)>>,
    http: reqwest::Client,
}

type ApiError = (StatusCode, Json<serde_json::Value>);

fn api_error(status: StatusCode, msg: impl Into<String>) -> ApiError {
    (status, Json(serde_json::json!({ "error": msg.into() })))
}

// any content/*.toml served verbatim as JSON — new fields need no server change
async fn serve_toml(path: &'static str) -> Result<Json<toml::Value>, ApiError> {
    let raw = tokio::fs::read_to_string(path).await.map_err(|e| {
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("cannot read {path}: {e}"),
        )
    })?;
    let parsed: toml::Value = toml::from_str(&raw).map_err(|e| {
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("{path} is not valid: {e}"),
        )
    })?;
    Ok(Json(parsed))
}

async fn get_experience() -> Result<Json<toml::Value>, ApiError> {
    serve_toml("content/experience.toml").await
}

async fn get_profile() -> Result<Json<toml::Value>, ApiError> {
    serve_toml("content/profile.toml").await
}

const PINNED_QUERY: &str = r#"
query {
  viewer {
    login
    pinnedItems(first: 6, types: REPOSITORY) {
      nodes {
        ... on Repository {
          name
          url
          description
          stargazerCount
          pushedAt
          primaryLanguage { name color }
        }
      }
    }
  }
}"#;

async fn fetch_pinned(state: &AppState) -> Result<RepoResponse, String> {
    let token = state
        .github_token
        .as_ref()
        .ok_or("GITHUB_TOKEN is not set on the server")?;

    let resp = state
        .http
        .post("https://api.github.com/graphql")
        .bearer_auth(token)
        .header("User-Agent", "portfolio-site")
        .json(&serde_json::json!({ "query": PINNED_QUERY }))
        .send()
        .await
        .map_err(|e| format!("github request failed: {e}"))?;

    let status = resp.status();
    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("github response was not json: {e}"))?;
    if !status.is_success() {
        return Err(format!("github returned {status}: {body}"));
    }
    if let Some(errors) = body.get("errors") {
        return Err(format!("github graphql errors: {errors}"));
    }

    let viewer = &body["data"]["viewer"];
    let user = viewer["login"].as_str().unwrap_or("unknown").to_string();
    let repos = viewer["pinnedItems"]["nodes"]
        .as_array()
        .map(|nodes| {
            nodes
                .iter()
                .filter_map(|n| {
                    Some(Repo {
                        name: n["name"].as_str()?.to_string(),
                        url: n["url"].as_str()?.to_string(),
                        description: n["description"].as_str().map(String::from),
                        stars: n["stargazerCount"].as_u64().unwrap_or(0),
                        language: n["primaryLanguage"]["name"].as_str().map(String::from),
                        language_color: n["primaryLanguage"]["color"].as_str().map(String::from),
                        pushed_at: n["pushedAt"].as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(RepoResponse {
        user,
        repos,
        fetched_at_unix: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
    })
}

async fn get_repos(State(state): State<Arc<AppState>>) -> Result<Json<RepoResponse>, ApiError> {
    if let Some((at, cached)) = state.repo_cache.read().await.as_ref() {
        if at.elapsed() < REPO_CACHE_TTL {
            return Ok(Json(cached.clone()));
        }
    }
    let fresh = fetch_pinned(&state)
        .await
        .map_err(|e| api_error(StatusCode::BAD_GATEWAY, e))?;
    *state.repo_cache.write().await = Some((Instant::now(), fresh.clone()));
    Ok(Json(fresh))
}

#[tokio::main]
async fn main() {
    let state = Arc::new(AppState {
        github_token: std::env::var("GITHUB_TOKEN").ok().filter(|t| !t.is_empty()),
        repo_cache: RwLock::new(None),
        http: reqwest::Client::new(),
    });

    let app = Router::new()
        .route("/api/experience", get(get_experience))
        .route("/api/profile", get(get_profile))
        .route("/api/repos", get(get_repos))
        .route_service("/experience", ServeFile::new("static/experience.html"))
        .route_service("/repos", ServeFile::new("static/repos.html"))
        .fallback_service(
            ServeDir::new("static").not_found_service(ServeFile::new("static/404.html")),
        )
        .with_state(state);

    let addr = std::env::var("BIND").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("bind failed");
    println!("listening on http://{addr}");
    axum::serve(listener, app).await.unwrap();
}
