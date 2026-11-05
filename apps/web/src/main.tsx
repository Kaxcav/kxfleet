import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "ui/tokens.css";
import "./app/styles.css";
import { App } from "./app/providers";
import { restoreCachedBranding } from "./lib/branding";

restoreCachedBranding(document.documentElement);
const el = document.getElementById("root");
if (!el) throw new Error("elemento #root ausente");

createRoot(el).render(<StrictMode><App /></StrictMode>);
