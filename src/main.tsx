import Play from "./play/Play";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {location.hash === "#play" ? <Play /> : <App />}
  </StrictMode>
);
