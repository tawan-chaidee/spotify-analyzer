import { mount } from "svelte";
import App from "./App.svelte";
import { registerChunkErrorRecovery } from "./services/errors";
import "./style.css";

registerChunkErrorRecovery();

const root = document.querySelector<HTMLElement>("#root");

if (!root) {
  throw new Error("Application root is missing.");
}

mount(App, { target: root });
