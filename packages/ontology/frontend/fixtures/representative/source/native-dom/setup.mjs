import { config } from "./config.mjs";

const form = document.querySelector("#setup-form");
form.addEventListener("submit", handleSetupSubmit);

async function handleSetupSubmit(event) {
  event.preventDefault();
  const input = new FormData(form).get("path");

  if (typeof input === "string" && input.trim()) {
    await fetch(config.setupUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: input.trim() }),
    });
  }
}
