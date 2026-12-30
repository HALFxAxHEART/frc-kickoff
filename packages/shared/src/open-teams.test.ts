import { describe, expect, test } from "bun:test";
import { MAX_LINKS_PER_KIND, classifyLink, isBuildThread, isRi3dThread, isRi3dRepo, isSeasonTitle, linkLabel, ownAccounts, pickLinks, takeTurns, teamNumbers } from "./open-teams";

describe("thread titles (real ones from the forum)", () => {
  test.each([
    ["8608 Wattage // 2027 Build Thread", [8608]],
    ["26-27 Pearadox 5414 Build Blog", [5414]],
    ["FRC 694 StuyPulse + 516 StuyPlus | 2027 Build Thread | Open Alliance", [694, 516]],
    ["Team 177 & 429 | Bobcat Robotics Program | 2026-2027 Build Thread", [177, 429]],
    ["2102 Build Thread 2026-2027 Open Alliance", [2102]],
    ["95 The Grasshoppers 2027 Build Thread", [95]],
    ["10063 SCRAP 2027 Build Thread!", [10063]],
    ["The REFINERY KitBot in 3 Days 2027 | Three KitBots on Swerve", []],
    ["FRC 7691 | 2025-2026 Build Thread | Open Alliance", [7691]],
  ])("%s", (title, want) => expect(teamNumbers(title)).toEqual(want));

  test("build threads are kept, chatter is not", () => {
    for (const t of ["8608 Wattage // 2027 Build Thread", "Team 2980 2027 Open Source Thread", "6956 Open Alliance 2027", "Team 581 Blazing Bulldogs 2026 Offseason Releases"]) expect(isBuildThread(t)).toBe(true);
    for (const t of ["FRC Bumper Mounting Recommendations", "[Split Thread] How Should Open Alliance Evolve?", "FTC 30358 Banana Bots | 2026–2027 Build Thread", "Me and a few members of Team 533 made a prediction algorithm for FRC matches!", 'The "How to make an interesting 2027 build thread" thread']) expect(isBuildThread(t)).toBe(false);
  });
  test("season titles", () => {
    expect(isSeasonTitle("26-27 Pearadox 5414 Build Blog")).toBe(true);
    expect(isSeasonTitle("FRC 6328 Mechanical Advantage 2026 Build Thread")).toBe(false);
  });
  test("Ri3D threads, without the requests for help", () => {
    expect(isRi3dThread("The REFINERY KitBot in 3 Days 2027 | Three KitBots on Swerve")).toBe(true);
    expect(isRi3dThread("Introducing Ri3D at UF – A New Robot in 3 Days Team!")).toBe(true);
    expect(isRi3dThread("Ri3D at UF – Looking to Borrow or Purchase a SystemCore")).toBe(false);
  });
});

describe("links", () => {
  test("sorts links by what they are", () => {
    const kind = (u: string) => classifyLink(u)?.kind ?? null;
    expect(kind("https://cad.onshape.com/documents/363f51f69b0f6094e6657347/w/2da37c11ab641d1d095c37e0")).toBe("cad");
    expect(kind("http://2026cad.spectrum3847.org/")).toBe("cad");
    expect(kind("https://github.com/Spectrum3847/2026-Spectrum")).toBe("code");
    expect(kind("https://youtu.be/N-Nf85hDx4Y?t=8")).toBe("video");
    expect(kind("https://photos.spectrum3847.org/2026-FRC")).toBe("photos");
    expect(kind("https://docs.google.com/document/d/abc/edit")).toBe("docs");
  });
  test("leaves out shops, forms, libraries, look-alike hosts and anything that is not a web address", () => {
    for (const u of ["https://www.amazon.ca/dp/B0", "https://docs.google.com/forms/d/e/x/viewform", "https://github.com/wpilibsuite/allwpilib", "https://notonshape.com/documents/363f51f69b0f6094e6657347", "https://cad.onshape.com/signin", "javascript:alert(1)", "nonsense"]) expect(classifyLink(u)).toBeNull();
  });
  test("the same document or video is listed once and each kind is capped", () => {
    const doc = "https://cad.onshape.com/documents/363f51f69b0f6094e6657347";
    expect(pickLinks([{ url: `${doc}/w/a` }, { url: `${doc}/w/b` }, { url: "https://youtu.be/abc" }, { url: "https://www.youtube.com/watch?v=abc" }])).toHaveLength(2);
    expect(pickLinks(Array.from({ length: 20 }, (_, i) => ({ url: `https://youtu.be/v${i}` })))).toHaveLength(MAX_LINKS_PER_KIND);
  });
  test("repeated labels are numbered, and a channel counts once whichever tab is linked", () => {
    const doc = (c: string) => ({ url: `https://cad.onshape.com/documents/${c.repeat(24)}` });
    expect(pickLinks([doc("a"), doc("b")]).map((l) => l.label)).toEqual(["Onshape document #1", "Onshape document #2"]);
    expect(pickLinks([doc("a")]).map((l) => l.label)).toEqual(["Onshape document"]);
    expect(pickLinks([{ url: "https://www.youtube.com/@denkbots" }, { url: "https://youtube.com/@Denkbots/streams" }])).toHaveLength(1);
  });
  test("GitHub accounts: the team's own, not another team's it linked", () => {
    const code = (o: string) => ({ kind: "code" as const, url: `https://github.com/${o}/x`, label: "" });
    expect(ownAccounts([code("9277-Sparkans"), code("FRCTeam2910"), code("9277-sparkans")], [9277])).toEqual(["9277-sparkans"]);
    expect(ownAccounts([code("StuyPulse"), code("frc6995")], [694, 516])).toEqual(["StuyPulse"]);
    expect(ownAccounts([code("4H-ALARM"), code("RoboJackets"), code("Team1306"), code("ISU-R13D")], [])).toEqual(["4H-ALARM", "RoboJackets", "ISU-R13D"]);
    expect(isRi3dRepo("Ri3DPurdue/Robot_2027")).toBe(true);
    expect(isRi3dRepo("RoboJackets/robocup-2027")).toBe(false);
  });
  test("taking turns", () => expect(takeTurns([1, 2, 3], [9])).toEqual([1, 9, 2, 3]));
  test("labels say what the link is", () => {
    expect(linkLabel("code", "https://github.com/Spectrum3847/2026-Spectrum", "GitHub - Spectrum3847/2026-Spectrum: Repo")).toBe("Spectrum3847/2026-Spectrum");
    expect(linkLabel("cad", "https://cad.onshape.com/documents/363f51f69b0f6094e6657347", "Onshape")).toBe("Onshape document");
    expect(linkLabel("video", "https://www.youtube.com/shorts/x", null)).toBe("YouTube short");
  });
});
