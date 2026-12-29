import type { Ri3dSeed } from "@frckickoff/shared";

// Ri3D groups that built in 2026 or announced 2027. `match` finds a group's new thread by its title, `lastThread` is
// its 2026 build thread on Chief Delphi. A new group's thread shows up on the page without being listed here.
export const RI3D_GROUPS: readonly Ri3dSeed[] = [
  { key: "lssu", name: "Ri3D at LSSU", place: "Lake Superior State University, Sault Ste. Marie, Michigan", michigan: true, match: /\blssu\b|lake superior/i },
  { key: "famnm", name: "FAMNM", place: "University of Michigan, Ann Arbor, Michigan", michigan: true, match: /famnm|university of michigan/i, lastThread: 509848 },
  { key: "mtu", name: "Ri3D@MTU", place: "Michigan Tech, Houghton, Michigan", michigan: true, match: /\bmtu\b|michigan tech/i, lastThread: 509003 },
  { key: "kettering", name: "Kettering University Robotics Network", place: "Kettering University, Flint, Michigan", michigan: true, match: /kettering/i, lastThread: 510435 },
  { key: "refinery-ki3d", name: "The REFINERY: KitBot in 3 Days", place: "Fort Wayne, Indiana", match: /refinery.*(?:kitbot|ki3d)/i },
  { key: "refinery", name: "The REFINERY Ri3D", place: "Fort Wayne, Indiana", match: /refinery/i, lastThread: 509382 },
  { key: "purdue-nw", name: "Ri3D@PNW", place: "Purdue University Northwest, Indiana", match: /\bpnw\b|purdue northwest/i, lastThread: 510746 },
  { key: "purdue", name: "Ri3D @ Purdue", place: "Purdue University, West Lafayette, Indiana", match: /purdue/i, lastThread: 509400, announcedUrl: "https://github.com/Ri3DPurdue/Robot_2027" },
  { key: "uf", name: "Ri3D at UF", place: "University of Florida, Gainesville, Florida", match: /\buf\b|university of florida/i },
  { key: "penn-state", name: "Ri3D at Penn State", place: "Penn State University, Pennsylvania", match: /penn state/i, lastThread: 510242 },
  { key: "cranberry", name: "Cranberry Alarm", place: "", match: /cranberry alarm/i, lastThread: 509306 },
  { key: "rusthounds", name: "RustHOUNDS", place: "", match: /rust\s?hounds/i, lastThread: 507612 },
  { key: "mit", name: "MIT Ri3D", place: "MIT, Cambridge, Massachusetts", match: /\bmit(?:'s|’s)?\b/i, lastThread: 509786 },
  { key: "georgia-tech", name: "RoboJackets Ri3D", place: "Georgia Tech, Atlanta, Georgia", match: /georgia tech|robojackets/i, lastThread: 510096 },
  { key: "ndsu", name: "Bison Robotics", place: "North Dakota State University, Fargo", match: /ndsu|bison robotics/i, lastThread: 509812 },
  { key: "umn", name: "UMN Robotics", place: "University of Minnesota", match: /\bumn\b/i, lastThread: 510192 },
  { key: "ucf", name: "KnightShift", place: "University of Central Florida, Orlando", match: /knightshift|\bucf\b/i, lastThread: 509994 },
  { key: "circle-city", name: "Circle City Circuits", place: "Indiana", match: /circle city/i, lastThread: 509780 },
  { key: "big-sky", name: "Big Sky Robotics", place: "Montana State University", match: /big sky/i, lastThread: 510254 },
  { key: "philly", name: "Philadelphia Community Ri3D", place: "Philadelphia, Pennsylvania", match: /philadelphia/i, lastThread: 510262 },
  { key: "ri3dmx", name: "Ri3Dmx", place: "Mexico", match: /ri3d\s?mx/i, lastThread: 509611 },
  { key: "quokkas", name: "Unqualified Quokkas", place: "", match: /quokkas/i, lastThread: 509552 },
  { key: "wa", name: "West Australian Ri3D", place: "Western Australia", match: /west(?:ern)? australia/i, lastThread: 511641 },
  { key: "iowa-state", name: "Ri3D at Iowa State", place: "Iowa State University, Ames, Iowa", match: /iowa state/i, lastThread: 508223 },
  { key: "fangv", name: "FANGV Ri3D", place: "Grand Valley State University, Grand Rapids, Michigan", michigan: true, match: /fangv/i, lastThread: 510102 },
  { key: "mines", name: "Colorado School of Mines Ri3D", place: "Golden, Colorado", match: /colorado school of mines/i, lastThread: 510554 },
];
