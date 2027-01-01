import { expect, it } from "vitest";
import { parseGuidePreset } from "../../src/core/guide-preset";
import { createTargetBuildPob2Xml, encodePob2ShareCode } from "../fixtures/pob2-xml";

const preset = {
  schemaVersion: 1,
  targetBuild: {
    title: "Guide target",
    pob2Export: encodePob2ShareCode(createTargetBuildPob2Xml()),
    guideUrl: "https://example.com/guide",
    guideNotes: "Collect both pieces."
  },
  milestoneBundles: [
    { name: "Defensive swap", notes: "", prerequisites: { minSpirit: 160 }, memberKeys: ["gear:Ring 1"] }
  ],
  slotDefaults: [{ upgradeKey: "gear:Ring 1", maxPriceEx: 42, weights: { life: 0.5 } }]
};

it("reads version 1 and rejects unsupported versions and extra fields at any depth", () => {
  expect(parseGuidePreset(JSON.stringify(preset)).preset).toEqual(preset);
  expect(() => parseGuidePreset("{")).toThrow(/valid JSON/i);
  expect(() => parseGuidePreset(JSON.stringify({ ...preset, schemaVersion: 2 }))).toThrow(/version/i);
  expect(() => parseGuidePreset(JSON.stringify({ ...preset, snapshots: [] }))).toThrow(/unexpected field/i);
  expect(() => parseGuidePreset(JSON.stringify({
    ...preset,
    slotDefaults: [{ ...preset.slotDefaults[0], watchEnabled: true }]
  }))).toThrow(/unexpected field/i);
  expect(() => parseGuidePreset(JSON.stringify({
    ...preset,
    targetBuild: { ...preset.targetBuild, pob2Export: "invalid" }
  }))).toThrow(/Target Build/i);
});

it("refuses recognizable credential material in shareable text", () => {
  const withNotes = (guideNotes: string) => JSON.stringify({
    ...preset, targetBuild: { ...preset.targetBuild, guideNotes }
  });
  expect(() => parseGuidePreset(withNotes("Copy POESESSID=example_cookie from the browser."))).toThrow(/credential/i);
  expect(() => parseGuidePreset(withNotes("https://discord.com/api/webhooks/1234/example-token"))).toThrow(/credential/i);
  expect(() => parseGuidePreset(JSON.stringify({
    ...preset,
    targetBuild: {
      ...preset.targetBuild,
      pob2Export: encodePob2ShareCode(createTargetBuildPob2Xml().replace(
        "</PathOfBuilding2>", "<Notes>POESESSID=example_cookie</Notes></PathOfBuilding2>"
      ))
    }
  }))).toThrow(/credential/i);
  expect(() => parseGuidePreset(JSON.stringify({
    ...preset,
    targetBuild: { ...preset.targetBuild, guideUrl: "https://%64iscord.com/api/webhooks/1234/example-token" }
  }))).toThrow(/credential/i);
  expect(() => parseGuidePreset(withNotes("Never share your POESESSID or Discord webhook."))).not.toThrow();
});

it("rejects colon-separated session values across preset fields and encoded builds", () => {
  const secret = "example_cookie";
  const values = [
    `POESESSID: ${secret}`,
    `"POESESSID": "${secret}"`,
    `'POESESSID': '${secret}'`,
    `"POESESSID"="${secret}"`
  ];
  const inputs = values.flatMap((value) => [
    { ...preset, targetBuild: { ...preset.targetBuild, title: value } },
    { ...preset, targetBuild: { ...preset.targetBuild, guideNotes: value } },
    { ...preset, milestoneBundles: [{ ...preset.milestoneBundles[0], notes: value }] },
    { ...preset, slotDefaults: [{ ...preset.slotDefaults[0], upgradeKey: `gear:${value}` }] },
    { ...preset, targetBuild: { ...preset.targetBuild, pob2Export: encodePob2ShareCode(
      createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Notes>${value}</Notes></PathOfBuilding2>`)
    ) } }
  ]);
  for (const input of inputs) {
    let message = "";
    try {
      parseGuidePreset(JSON.stringify(input));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/credential/i);
    expect(message).not.toContain(secret);
  }
  for (const guideNotes of ["Never share POESESSID.", '"POESESSID": ""', "POESESSID:"]) {
    expect(() => parseGuidePreset(JSON.stringify({
      ...preset, targetBuild: { ...preset.targetBuild, guideNotes }
    }))).not.toThrow();
  }
});

it("preserves session warnings and rejects encoded webhook URLs", () => {
  const warning = "POESESSID: never, ever share this cookie";
  for (const input of [
    { ...preset, targetBuild: { ...preset.targetBuild, guideNotes: warning } },
    { ...preset, targetBuild: { ...preset.targetBuild, pob2Export: encodePob2ShareCode(
      createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Notes>${warning}</Notes></PathOfBuilding2>`)
    ) } }
  ]) expect(() => parseGuidePreset(JSON.stringify(input))).not.toThrow();

  for (const url of [
    "https://discord.com/api/webhooks/123/%61bc",
    "https://%64iscord.com/%61pi/%77ebhooks/123/a%62c",
    "https://discord.com/api/%2577ebhooks/123/abc",
    "https://DiscordApp.com:443/api/webhooks/123/token",
    "https://discord.com:8443/api/webhooks/123/token"
  ]) {
    for (const input of [
      { ...preset, targetBuild: { ...preset.targetBuild, guideUrl: url } },
      { ...preset, milestoneBundles: [{ ...preset.milestoneBundles[0], notes: url }] },
      { ...preset, targetBuild: { ...preset.targetBuild, pob2Export: encodePob2ShareCode(
        createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Notes>${url}</Notes></PathOfBuilding2>`)
      ) } }
    ]) {
      let message = "";
      try { parseGuidePreset(JSON.stringify(input)); } catch (error) { message = (error as Error).message; }
      expect(message).toMatch(/credential/i);
      expect(message).not.toContain(url);
    }
  }
});

it("rejects a session value followed by prose", () => {
  const value = "POESESSID: abc123 is my cookie";
  for (const targetBuild of [
    { ...preset.targetBuild, guideNotes: value },
    { ...preset.targetBuild, pob2Export: encodePob2ShareCode(
      createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Notes>${value}</Notes></PathOfBuilding2>`)
    ) }
  ]) {
    expect(() => parseGuidePreset(JSON.stringify({ ...preset, targetBuild }))).toThrow(/credential/i);
  }
});

it("rejects XML-encoded credentials outside notes", () => {
  for (const content of [
    '<Extra title="POESESSID=&quot;abc123&quot;"/>',
    '<Extra>https://discord.com/api/webhooks/123/&#97;bc</Extra>'
  ]) {
    const xml = createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `${content}</PathOfBuilding2>`);
    for (const pob2Export of [xml, encodePob2ShareCode(xml)]) {
      expect(() => parseGuidePreset(JSON.stringify({ ...preset, targetBuild: { ...preset.targetBuild, pob2Export } })))
        .toThrow(/credential/i);
    }
  }
});

it("rejects percent-encoded session credentials in shareable content", () => {
  for (const value of ["POESESSID%3Dabc123", "%50OESESSID%3A%20%61bc123", "POESESSID%253Dabc123"]) {
    const xml = createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Extra title="${value.replace("%3D", "&#x3d;")}"/></PathOfBuilding2>`);
    for (const input of [
      { ...preset, targetBuild: { ...preset.targetBuild, guideNotes: value } },
      { ...preset, milestoneBundles: [{ ...preset.milestoneBundles[0], notes: value }] },
      { ...preset, targetBuild: { ...preset.targetBuild, pob2Export: encodePob2ShareCode(xml) } }
    ]) {
      let message = "";
      try { parseGuidePreset(JSON.stringify(input)); } catch (error) { message = (error as Error).message; }
      expect(message).toMatch(/credential/i);
      expect(message).not.toContain("abc123");
      expect(message).not.toContain(value);
    }
  }
  for (const guideNotes of ["POESESSID%3A%20never%20share%20this%20cookie", "POESESSID%3A%2032%20characters%20long"]) {
    expect(() => parseGuidePreset(JSON.stringify({ ...preset, targetBuild: { ...preset.targetBuild, guideNotes } }))).not.toThrow();
  }
});

it("rejects long session tokens in prose but accepts length descriptions", () => {
  const secret = "abcdefabcdefabcdefabcdefabcdefab";
  for (const notes of [`POESESSID: ${secret} is my cookie`, `POESESSID: ${secret.toUpperCase()} is my cookie`]) {
    for (const targetBuild of [
      { ...preset.targetBuild, guideNotes: notes },
      { ...preset.targetBuild, pob2Export: encodePob2ShareCode(
        createTargetBuildPob2Xml().replace("</PathOfBuilding2>", `<Notes>${notes}</Notes></PathOfBuilding2>`)
      ) }
    ]) {
      let message = "";
      try { parseGuidePreset(JSON.stringify({ ...preset, targetBuild })); } catch (error) { message = (error as Error).message; }
      expect(message).toMatch(/credential/i);
      expect(message.toLowerCase()).not.toContain(secret);
    }
  }
  for (const guideNotes of ["POESESSID: 32 characters long", "POESESSID: never, ever share this cookie"]) {
    expect(() => parseGuidePreset(JSON.stringify({ ...preset, targetBuild: { ...preset.targetBuild, guideNotes } }))).not.toThrow();
  }
});
