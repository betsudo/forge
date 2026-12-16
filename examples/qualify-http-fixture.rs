use anyhow::{Context, Result};
#[tokio::main]
async fn main() -> Result<()> {
    let directory = std::env::args_os()
        .nth(1)
        .context("export directory required")?;
    let params = std::env::args_os().nth(2).map(std::path::PathBuf::from);
    let result = midnight_zkir_forge::application::qualify_export(
        std::path::Path::new(&directory),
        params.as_deref(),
    )
    .await?;
    println!("{}", result);
    Ok(())
}
