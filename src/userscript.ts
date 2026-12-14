import css from "./ui/styles.css";
import "./content.ts";

const style = document.createElement("style");
style.textContent = css;
document.head.append(style);
