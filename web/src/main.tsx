import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/mobile.css";
import "./styles/print.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// No StrictMode: its double effect run would open two draft sessions on the server.
createRoot(document.getElementById("root")!).render(<App />);
