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
