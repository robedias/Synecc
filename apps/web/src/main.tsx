import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { paletteCss } from "@synecc/ui";
import { App } from "./App";
import "./app.css";

// Palette tokens come from @synecc/ui so the web app, the panel and the tests share one definition.
const style = document.createElement("style");
style.textContent = paletteCss();
document.head.prepend(style);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(<StrictMode><App /></StrictMode>);
