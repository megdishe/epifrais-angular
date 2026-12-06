import { Component, Input } from "@angular/core";
const paths: Record<string, string> = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  receipt:
    "M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5-2 1.5-3-1.5L9 21l-2-1.5L5 21z M8 8h8 M8 12h8 M8 16h4",
  scan: "M8 3H4a1 1 0 0 0-1 1v4 M16 3h4a1 1 0 0 1 1 1v4 M21 16v4a1 1 0 0 1-1 1h-4 M8 21H4a1 1 0 0 1-1-1v-4 M5 12h14",
  user: "M20 21a8 8 0 0 0-16 0 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  plus: "M12 5v14 M5 12h14",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12 M18 6 6 18",
  arr: "M5 12h14 m-6-6 6 6-6 6",
  download: "M12 3v12 m-5-5 5 5 5-5 M4 16v4h16v-4",
  calendar: "M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18",
  wallet: "M3 6h16v4 M3 6l13-3v3 M3 6v14h18V10H8 M21 13h-5v4h5",
  chart: "M4 20V9 M10 20V4 M16 20v-7 M22 20v-9",
  folder: "M3 6h6l2 2h10v12H3z",
  shield: "m12 3 8 3v5c0 5-4 8-8 11-4-3-8-6-8-11V6z m-4 9 3 3 5-6",
  camera: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  upload: "M12 16V4 m-5 5 5-5 5 5 M4 16v5h16v-5",
  file: "M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h6",
  logout: "M9 4H4v16h5 M9 12h12 m-4-4 4 4-4 4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 m-2 5 6 6",
  layers: "m12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2",
  restaurant: "M4 3v6c0 4 6 4 6 0V3 M7 3v19 M19 22V3c-4 1-5 7-5 11h5",
  train: "M5 4h14v14H5z M5 10h14 M8 18l-3 4 M16 18l3 4",
  bed: "M3 21V5 M3 15h18v6 M5 11h5v4 M10 9h9l2 6",
  bag: "M4 7h16l1 14H3z M8 8V5a4 4 0 0 1 8 0v3",
  wifi: "M2 8a16 16 0 0 1 20 0 M5 12a11 11 0 0 1 14 0 M8 16a6 6 0 0 1 8 0 M12 20h.01",
  building: "M4 21h16 M6 21V3h12v18 M9 7h1 M14 7h1 M9 11h1 M14 11h1",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  gear: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41",
  moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z",
  contrast: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 3v18 M12 3a9 9 0 0 1 0 18z",
  check: "m5 12 5 5L20 7",
};
@Component({
  selector: "ico",
  standalone: true,
  template:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="path"/></svg>',
  styles: [
    ":host{display:inline-flex;width:1.15em;height:1.15em;flex:none}svg{width:100%;height:100%}",
  ],
})
export class Icon {
  @Input() name = "receipt";
  get path() {
    return paths[this.name] || paths["receipt"];
  }
}
