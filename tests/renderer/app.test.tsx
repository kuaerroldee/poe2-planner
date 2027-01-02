// @vitest-environment jsdom
import type { LiveAlertsApi, LiveAlertsState, LiveAlertsUpdate } from "../../src/shared/live-alerts-api";
import type { SetupApi } from "../../src/shared/setup-api";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Trade2Client, TradeListingOffer } from "../../src/core/trade";
import { openPlannerWorkspace, type PlannerWorkspace } from "../../src/main/workspace";
import { App } from "../../src/renderer/App";
import { OfferSelectionPanel } from "../../src/renderer/views/ListingDrawer";
import {
  createAltProfilePob2Xml,
  createDiffSnapshotPob2Xml,
  createSamplePob2Xml,
  createTargetBuildPob2Xml,
  encodePob2ShareCode
} from "../fixtures/pob2-xml";

const cleanups: Array<() => void> = [];

function createMockTradeClient(now: () => Date, offersOverride?: Record<string, TradeListingOffer[]>): {
  client: Trade2Client;
  searchSlot: ReturnType<typeof vi.fn>;
  syncEconomyRates: ReturnType<typeof vi.fn>;
} {
  const defaultRingOffers: TradeListingOffer[] = [
    {
      id: "viper",
      name: "Viper Band",
      baseType: "Ruby Ring",
      itemLevel: 81,
      corrupted: false,
      inPerson: false,
      seller: "s1",
      priceAmount: 28,
      priceCurrency: "exalted",
      normalizedPriceEx: 28,
      openSockets: 0,
      iconUrl: null,
      mods: { fire: 24, str: 16, life: 62, chaos: 19 },
      modLines: ["+24% to Fire Resistance", "+16 to Strength", "+62 to maximum Life"],
      dpsDelta: 6100,
      ehpDelta: 4320,
      whisper: "@s1 Hi, I want to buy Viper Band for 28 exalted",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/ring-q"
    },
    {
      id: "dusk",
      name: "Dusk Loop",
      baseType: "Prismatic Ring",
      itemLevel: 83,
      corrupted: false,
      inPerson: false,
      seller: "s2",
      priceAmount: 38,
      priceCurrency: "exalted",
      normalizedPriceEx: 38,
      openSockets: 0,
      iconUrl: null,
      mods: { fire: 21, str: 14, es: 54, cold: 10, lightning: 10 },
      modLines: ["+21% to Fire Resistance", "+14 to Strength", "+54 to maximum Energy Shield"],
      dpsDelta: 7400,
      ehpDelta: 3980,
      whisper: "@s2 Hi, I want to buy Dusk Loop for 38 exalted",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/ring-q"
    },
    {
      id: "gloom",
      name: "Gloom Twirl",
      baseType: "Ruby Ring",
      itemLevel: 80,
      corrupted: false,
      inPerson: true,
      seller: "s3",
      priceAmount: 20,
      priceCurrency: "exalted",
      normalizedPriceEx: 20,
      openSockets: 0,
      iconUrl: null,
      mods: { fire: 22, str: 12, life: 71 },
      modLines: ["+22% to Fire Resistance", "+12 to Strength", "+71 to maximum Life"],
      dpsDelta: 4800,
      ehpDelta: 4410,
      whisper: "@s3 Hi, I want to buy Gloom Twirl for 20 exalted",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/ring-q"
    }
  ];

  const defaultArmourOffers: TradeListingOffer[] = [
    {
      id: "mirage",
      name: "Mirage Shroud",
      baseType: "Sleek Jacket",
      itemLevel: 81,
      corrupted: false,
      inPerson: false,
      seller: "a1",
      priceAmount: 245,
      priceCurrency: "exalted",
      normalizedPriceEx: 245,
      openSockets: 2,
      iconUrl: null,
      mods: { spirit: 52, evasion: 1180, es: 340, fire: 24 },
      modLines: ["+52 to Spirit", "+1180 to Evasion Rating", "+340 to maximum Energy Shield"],
      dpsDelta: 2550,
      ehpDelta: 6340,
      whisper: "@a1 Mirage Shroud",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/armour-q"
    },
    {
      id: "blight",
      name: "Blight Coat",
      baseType: "Sleek Jacket",
      itemLevel: 83,
      corrupted: false,
      inPerson: true,
      seller: "a2",
      priceAmount: 185,
      priceCurrency: "exalted",
      normalizedPriceEx: 185,
      openSockets: 2,
      iconUrl: null,
      mods: { spirit: 54, evasion: 1220, es: 365, cold: 28 },
      modLines: ["+54 to Spirit", "+1220 to Evasion Rating", "+365 to maximum Energy Shield"],
      dpsDelta: 2600,
      ehpDelta: 6600,
      whisper: "@a2 Blight Coat",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/armour-q"
    },
    {
      id: "dread",
      name: "Dread Veil",
      baseType: "Sleek Jacket",
      itemLevel: 84,
      corrupted: false,
      inPerson: false,
      seller: "a3",
      priceAmount: 285,
      priceCurrency: "exalted",
      normalizedPriceEx: 285,
      openSockets: 1,
      iconUrl: null,
      mods: { spirit: 56, evasion: 1080, es: 390, fire: 18 },
      modLines: ["+56 to Spirit", "+1080 to Evasion Rating", "+390 to maximum Energy Shield"],
      dpsDelta: 2790,
      ehpDelta: 6950,
      whisper: "@a3 Dread Veil",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/armour-q"
    }
  ];

  const syncEconomyRates = vi.fn(async (league: string) => ({
    league,
    fetchedAt: now().toISOString(),
    exaltedPerDivine: 85,
    ratesInExalted: { exalted: 1, ex: 1, divine: 85, div: 85, chaos: 3.5 },
    itemPricesInExalted: {
      "Greater Jeweller's Orb": 38,
      "Diluted Liquid Ire": 11,
      "Concentrated Liquid Suffering": 9,
      "Liquid Paranoia": 8,
      "Desert Rune": 2
    }
  }));

  const searchSlot = vi.fn(async (_league: string, payload: { query: { filters?: { type_filters?: { filters?: { category?: { option?: string } } } } } }) => {
    const category = payload.query.filters?.type_filters?.filters?.category?.option;
    const offers =
      category === "armour.chest"
        ? (offersOverride?.["gear:Body Armour"] ?? defaultArmourOffers)
        : (offersOverride?.["gear:Ring 1"] ?? defaultRingOffers);
    return {
      searchId: category === "armour.chest" ? "armour-q" : "ring-q",
      tradeUrl: `https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/${category === "armour.chest" ? "armour-q" : "ring-q"}`,
      fetchedAt: now().toISOString(),
      warnings: [],
      offers
    };
  });

  const client = {
    syncCatalog: vi.fn(async () => ({
      fetchedAt: now().toISOString(),
      leagues: ["Dawn of the Hunt", "Standard"],
      stats: [
        { id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" },
        { id: "explicit.stat_str", text: "+# to Strength", type: "explicit" },
        { id: "explicit.stat_spirit", text: "+# to Spirit", type: "explicit" }
      ],
      itemBases: ["Ruby Ring", "Prismatic Ring", "Sleek Jacket"]
    })),
    syncEconomyRates,
    searchSlot
  } as unknown as Trade2Client;

  return { client, searchSlot, syncEconomyRates };
}

function createTestWorkspace(
  now: () => Date,
  existingDir?: string,
  tradeClient?: Trade2Client
): {
  ws: PlannerWorkspace;
  dir: string;
} {
  const dir = existingDir ?? mkdtempSync(path.join(tmpdir(), "poe2planner-ui-test-"));
  const ws = openPlannerWorkspace({
    userDataDir: dir,
    clock: now,
    tradeClient: tradeClient ?? createMockTradeClient(now).client
  });
  if (!existingDir) {
    cleanups.push(() => {
      ws.close();
      rmSync(dir, { recursive: true, force: true });
    });
  } else {
    cleanups.push(() => ws.close());
  }
  return { ws, dir };
}

async function importSnapshotViaModal(
  user: ReturnType<typeof userEvent.setup>,
  input: string
) {
  await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
  const dialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
  const textarea = within(dialog).getByLabelText("PoB2 share code or XML");
  expect(textarea).toHaveFocus();
  await user.click(textarea);
  await user.paste(input);
  await user.click(within(dialog).getByRole("button", { name: "Import Snapshot" }));
  return dialog;
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

describe("App (Redesigned Upgrade plan + Trade editor)", () => {
  it("renders the redesigned top navigation, empty state, and live Divine-to-Exalted rate", async () => {
    const now = new Date("2026-12-30T01:18:00.000Z");
    const { ws } = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);

    expect(await screen.findByText("No Snapshot yet")).toBeInTheDocument();
    expect(screen.getByText("PoE 2 Planner")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Planner views" });
    expect(within(nav).getByRole("button", { name: "Upgrade plan" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(within(nav).getByRole("button", { name: "Trade" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Character" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Guide" })).toBeInTheDocument();
    expect(await screen.findByText("1 Div = 85 ex")).toBeInTheDocument();
  });

  it("hydrates a persisted Snapshot, updates age on timer, and displays full requirements in Character view", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "poe2planner-ui-persist-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));

    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const initialWs = openPlannerWorkspace({
      userDataDir: dir,
      clock: () => currentTime,
      tradeClient: createMockTradeClient(() => currentTime).client
    });
    const profileId = (await initialWs.getWorkspaceState()).activeProfileId;
    await initialWs.importSnapshot(profileId, createSamplePob2Xml());
    initialWs.close();

    vi.useFakeTimers();
    vi.setSystemTime(currentTime);
    const { ws } = createTestWorkspace(() => currentTime, dir);
    render(<App api={ws} now={() => currentTime} />);

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText(/Snapshot just now/)).toBeInTheDocument();

    currentTime = new Date("2026-12-30T01:02:00.000Z");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText(/Snapshot 2m ago/)).toBeInTheDocument();

    // Open Character view
    await act(async () => {
      screen.getByRole("button", { name: "Character" }).click();
    });
    expect(screen.getByRole("heading", { name: "Requirements" })).toBeInTheDocument();
    expect(screen.getByText("142,800")).toBeInTheDocument();
    expect(screen.getByText("64% / 75%")).toBeInTheDocument();
    expect(screen.getByText("Tempest Edge")).toBeInTheDocument();
    expect(screen.getByText(/Concentrated Effect \(disabled\)/)).toBeInTheDocument();
  });

  it("imports valid share codes and raw XML, rejects invalid imports without losing state, and isolates profiles", async () => {
    const user = userEvent.setup();
    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => currentTime);

    render(<App api={ws} now={() => currentTime} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, encodePob2ShareCode(createSamplePob2Xml()));
    expect(await screen.findByText(/Snapshot just now/)).toBeInTheDocument();

    // Invalid import leaves existing Snapshot intact
    const syncDialog = await importSnapshotViaModal(user, "!!!corrupted-share-code!!!");
    expect(await within(syncDialog).findByRole("alert")).toHaveTextContent(/share code/i);
    expect(syncDialog).toHaveAttribute("open");
    await user.click(within(syncDialog).getByRole("button", { name: "Cancel" }));

    // Create second profile
    currentTime = new Date("2026-12-30T01:18:00.000Z");
    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));
    expect(await within(profileDialog).findByRole("alert")).toHaveTextContent(/name/i);
    await user.type(within(profileDialog).getByLabelText("Profile name"), "KaelStorm");
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));

    expect(await screen.findByText("No Snapshot yet")).toBeInTheDocument();
    await importSnapshotViaModal(user, createAltProfilePob2Xml());
    await user.click(screen.getByRole("button", { name: "Character" }));
    expect(await screen.findByText(/68,200/)).toBeInTheDocument();

    // Switch back to Main Character
    await user.selectOptions(
      screen.getByLabelText("Active character profile and league"),
      "Main Character · Dawn of the Hunt"
    );
    expect(await screen.findByText(/142,800/)).toBeInTheDocument();
    expect(screen.getAllByText(/Snapshot 18m ago/).length).toBeGreaterThanOrEqual(1);
  });

  it("loads a hybrid Target Build, displays Guide notes & Milestone Bundle locking in Guide view, and unlocks when Spirit rises", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 })
    );

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Load Target Build" }));

    const targetDialog = screen.getByRole("dialog", { name: "Target Build & Notes" });
    const targetInput = within(targetDialog).getByLabelText("Target Build PoB2 share code or XML");
    await user.click(targetInput);
    await user.paste(encodePob2ShareCode(createTargetBuildPob2Xml()));
    await user.type(
      within(targetDialog).getByLabelText("Guide URL"),
      "https://poe.ninja/poe2/pob/31d08"
    );
    await user.type(
      within(targetDialog).getByLabelText("Progression & Milestone Bundle notes"),
      "Equip Spirit chest + amulet + recoup jewel together at 160 Spirit."
    );
    await user.click(within(targetDialog).getByRole("button", { name: "Save Target Build" }));

    // Upgrade plan leads with the next safe upgrade and Up next queue
    expect(await screen.findByRole("heading", { name: "Next upgrade" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Up next" })).toBeInTheDocument();

    // Open Guide view to manage Target Build notes and Milestone Bundles
    await user.click(screen.getByRole("button", { name: "Guide" }));
    expect(await screen.findByText("Peuget2 Immortal Whirling Blades")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "https://poe.ninja/poe2/pob/31d08" })
    ).toHaveAttribute("href", "https://poe.ninja/poe2/pob/31d08");
    expect(
      within(screen.getByRole("main")).getByText(
        /Equip Spirit chest \+ amulet \+ recoup jewel together at 160 Spirit\./
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "+ Milestone Bundle" }));
    const bundleDialog = screen.getByRole("dialog", { name: "Create Milestone Bundle" });
    await user.type(within(bundleDialog).getByLabelText("Bundle name"), "Immortal Defensive Swap");
    await user.type(within(bundleDialog).getByLabelText("Min Spirit"), "160");
    await user.click(within(bundleDialog).getByLabelText(/Body Armour — Immortal Shroud/i));
    await user.click(within(bundleDialog).getByLabelText(/Jewel \(Node 26725\)/i));
    await user.click(within(bundleDialog).getByRole("button", { name: "Save Bundle" }));

    expect(await screen.findByText(/Locked · 0\/2 matched/)).toBeInTheDocument();

    // Import higher-Spirit Snapshot to unlock bundle
    await importSnapshotViaModal(
      user,
      createDiffSnapshotPob2Xml({
        spirit: 160,
        spiritUnreserved: 15,
        fireResist: 75,
        chaosResist: 50,
        str: 120,
        reqStr: 114
      })
    );
    expect(await screen.findByText(/Ready · 0\/2 matched/)).toBeInTheDocument();
  });

  it("opens ListingDrawer on View listings, copies whisper, shows non-gear View steps with poe.ninja materials, and jumps to Trade editor", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);

    render(<App api={ws} now={() => now} />);

    // Open Ring 1 listings from Up next (Amulet and Ring 1 both tie as cap-fix; Amulet sorts first alphabetically).
    await user.click(await screen.findByRole("button", { name: /Ring 1 —/i }));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Viper Band")).toBeInTheDocument();
    expect(within(drawer).getByText("Dusk Loop")).toBeInTheDocument();
    expect(within(drawer).getAllByRole("link", { name: /Open on Trade2/i })[0]!).toHaveAttribute(
      "href",
      "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/ring-q"
    );

    await user.click(within(drawer).getAllByRole("button", { name: "Copy Whisper" })[0]!);
    expect(await within(drawer).findByRole("button", { name: "Copied" })).toBeInTheDocument();

    // Jump straight from drawer to Trade editor for the same slot
    await user.click(within(drawer).getByRole("button", { name: /Edit search filters/i }));
    expect(await screen.findByRole("heading", { name: "Trade search" })).toBeInTheDocument();

    // Switch back to Upgrade plan and open View steps for Subterfuge Mask anoint
    await user.click(screen.getByRole("button", { name: "Upgrade plan" }));
    await user.selectOptions(screen.getByLabelText("Filter remaining upgrades"), "anoint");
    await user.click(screen.getByRole("button", { name: /Amulet Anoint — Subterfuge Mask/i }));
    const stepsDrawer = await screen.findByRole("dialog");
    expect(within(stepsDrawer).getByText("Diluted Liquid Ire")).toBeInTheDocument();
    expect(within(stepsDrawer).getByText("11 ex")).toBeInTheDocument();
    expect(within(stepsDrawer).getByText("28 ex")).toBeInTheDocument();
  });

  it("drives Trade editor Show first, Prioritize stats reorder, Set points per stat + Minimum points, Include In-Person, and watch-preserving Reset filters", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    expect(await screen.findByRole("heading", { name: "Trade search" })).toBeInTheDocument();

    const getOfferNames = () =>
      screen.getAllByTestId("trade-offer-name").map((el) => el.textContent ?? "");

    expect(getOfferNames()).toEqual(["Viper Band", "Dusk Loop"]);

    // Show first -> Most Energy Shield
    const resultsSection = screen.getByRole("region", { name: /results$/i });
    await user.selectOptions(screen.getByLabelText("Show first"), "es");
    expect(getOfferNames()).toEqual(["Dusk Loop", "Viper Band"]);
    expect(within(resultsSection).getByText(/\+54 Energy Shield.*10 ex more/i)).toBeInTheDocument();

    // Tick Prioritize stats -> disables Show first & Set points per stat, starts with [es, life]
    await user.click(screen.getByLabelText("Prioritize stats"));
    expect(screen.getByLabelText("Show first")).toBeDisabled();
    expect(screen.getByLabelText("Set points per stat")).toBeDisabled();
    expect(getOfferNames()).toEqual(["Dusk Loop", "Viper Band"]);

    // Move Life up above Energy Shield -> Viper Band leads
    await user.click(screen.getByRole("button", { name: "Move Life up" }));
    expect(getOfferNames()).toEqual(["Viper Band", "Dusk Loop"]);

    // Untick Prioritize stats -> restores Show first (Most ES -> Dusk Loop)
    await user.click(screen.getByLabelText("Prioritize stats"));
    expect(screen.getByLabelText("Show first")).not.toBeDisabled();
    expect(getOfferNames()).toEqual(["Dusk Loop", "Viper Band"]);

    // Tick Set points per stat -> Viper Band (90) > Dusk Loop (72)
    await user.click(screen.getByLabelText("Set points per stat"));
    expect(getOfferNames()).toEqual(["Viper Band", "Dusk Loop"]);

    // Raise Energy Shield weight from 0.5 to 1 -> Dusk Loop leads (99 vs 90)
    const esSlider = screen.getByLabelText("Points per Energy Shield");
    fireEvent.change(esSlider, { target: { value: "1" } });
    expect(await screen.findByText(/Energy Shield/i, { selector: "label" })).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(getOfferNames()).toEqual(["Dusk Loop", "Viper Band"]);
    });

    // Minimum points 98 -> only Dusk Loop qualifies
    const minPoints = screen.getByLabelText("Minimum points");
    await user.clear(minPoints);
    await user.type(minPoints, "98");
    await vi.waitFor(() => {
      expect(getOfferNames()).toEqual(["Dusk Loop"]);
    });

    // Unticking Set points per stat restores both offers
    await user.click(screen.getByLabelText("Set points per stat"));
    await vi.waitFor(() => {
      expect(getOfferNames()).toEqual(["Dusk Loop", "Viper Band"]);
    });

    // Enable Watch, then Reset filters -> Watch stays checked, sort resets to price
    const watchBox = screen.getByLabelText(/Watch Ring 1/i);
    await user.click(watchBox);
    expect(watchBox).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(await screen.findByLabelText("Show first")).toHaveValue("price");
    expect(screen.getByLabelText(/Watch Ring 1/i)).toBeChecked();

    // Switch to Body Armour, search Trade2, include In-Person, then Prioritize stats [es, evasion, fire] -> 40 ex more than Mirage Shroud
    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Body Armour");
    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    expect(await screen.findByText("Mirage Shroud")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Include In-Person listings"));
    await user.click(screen.getByLabelText("Prioritize stats"));
    await user.selectOptions(screen.getByLabelText("Add priority"), "fire");
    expect(getOfferNames()).toEqual(["Dread Veil", "Mirage Shroud", "Blight Coat"]);
    const armourResults = screen.getByRole("region", { name: /Body Armour results$/i });
    expect(within(armourResults).getByText(/Energy Shield breaks the tie.*40 ex more/i)).toBeInTheDocument();
  });

  it("ignores a stale in-flight profile switch that resolves after creating a new profile", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const mainProfileId = (await ws.getWorkspaceState()).activeProfileId;
    const withAlt = await ws.createProfile({ name: "Stale Target", league: "Standard" });
    const staleProfileId = withAlt.activeProfileId;
    await ws.selectProfile(mainProfileId);

    let resolveStaleSelect!: (value: Awaited<ReturnType<typeof ws.selectProfile>>) => void;
    const wrappedApi = {
      ...ws,
      selectProfile: (profileId: string) => {
        if (profileId === staleProfileId) {
          return new Promise<Awaited<ReturnType<typeof ws.selectProfile>>>((resolve) => {
            resolveStaleSelect = resolve;
          });
        }
        return ws.selectProfile(profileId);
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    const select = await screen.findByLabelText("Active character profile and league");
    await user.selectOptions(select, "Stale Target · Standard");

    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    await user.type(within(profileDialog).getByLabelText("Profile name"), "Fresh Profile");
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));
    expect(await screen.findByDisplayValue("Fresh Profile · Dawn of the Hunt")).toBeInTheDocument();

    const staleResolvedState = await ws.selectProfile(staleProfileId);
    await act(async () => {
      resolveStaleSelect(staleResolvedState);
      await Promise.resolve();
    });

    expect(screen.getByLabelText("Active character profile and league")).toHaveDisplayValue(
      "Fresh Profile · Dawn of the Hunt"
    );
  });

  it("does not report Copied when clipboard writeText rejects or is unavailable", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);

    render(<App api={ws} now={() => now} />);
    const ringButton = await screen.findByRole("button", { name: /Ring 1 —/i });

    const writeTextSpy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Clipboard denied"));

    await user.click(ringButton);
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Viper Band")).toBeInTheDocument();

    await user.click(within(drawer).getAllByRole("button", { name: "Copy Whisper" })[0]!);
    expect(writeTextSpy).toHaveBeenCalledTimes(1);
    expect(within(drawer).queryByRole("button", { name: "Copied" })).not.toBeInTheDocument();
    expect(within(drawer).getAllByRole("button", { name: "Copy Whisper" }).length).toBeGreaterThan(0);
    writeTextSpy.mockRestore();
  });

  it("preserves rapid sequential filter edits and clamps out-of-range numeric inputs to IPC bounds", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);

    const savedPayloads: Array<{ includeInPerson: boolean; showFirst: string; minItemLevel: number; maxPriceEx: number | null }> = [];
    const wrappedApi = {
      ...ws,
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        savedPayloads.push({
          includeInPerson: filter.includeInPerson,
          showFirst: filter.showFirst,
          minItemLevel: filter.minItemLevel,
          maxPriceEx: filter.maxPriceEx
        });
        return ws.saveSlotFilter(pid, filter);
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    expect(await screen.findByRole("heading", { name: "Trade search" })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Include In-Person listings"));
    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "es" } });

    await vi.waitFor(() => {
      expect(savedPayloads.length).toBe(2);
    });
    expect(savedPayloads[1]).toMatchObject({ includeInPerson: true, showFirst: "es" });
    expect(screen.getByLabelText("Include In-Person listings")).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("es");

    fireEvent.change(screen.getByLabelText("Minimum item level"), { target: { value: "999" } });
    fireEvent.change(screen.getByLabelText("Max price in ex"), { target: { value: "99999999" } });

    await vi.waitFor(() => {
      expect(savedPayloads.length).toBe(4);
    });
    expect(savedPayloads[3]).toMatchObject({ minItemLevel: 100, maxPriceEx: 1_000_000 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ignores stale search errors and late finally clearing after switching slots", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);

    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (state: Awaited<ReturnType<typeof ws.searchSlotListings>>) => void;
    let callCount = 0;
    const wrappedApi = {
      ...ws,
      searchSlotListings: (pid: string, key: string, force?: boolean) => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<Awaited<ReturnType<typeof ws.searchSlotListings>>>((_res, rej) => {
            rejectFirst = rej;
          });
        }
        return new Promise<Awaited<ReturnType<typeof ws.searchSlotListings>>>((res) => {
          resolveSecond = res;
          void pid;
          void key;
          void force;
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    expect(await screen.findByRole("button", { name: "Searching…" })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Body Armour");
    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    expect(screen.getByRole("button", { name: "Searching…" })).toBeDisabled();

    await act(async () => {
      rejectFirst(new Error("Old slot search failed"));
      await Promise.resolve();
    });
    expect(screen.queryByText("Old slot search failed")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Searching…" })).toBeDisabled();

    const bodyState = await ws.searchSlotListings(profileId, "gear:Body Armour", true);
    await act(async () => {
      resolveSecond(bodyState);
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Search Trade2" })).toBeEnabled();
  });

  it("exposes editor order-note without aria-hidden as status for narrow-screen parity", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    await user.selectOptions(screen.getByLabelText("Show first"), "es");

    const editorSection = screen.getByRole("region", { name: /search filters$/i });
    const editorNote = within(editorSection).getByRole("status");
    expect(editorNote).toHaveTextContent(/\+54 Energy Shield.*10 ex more/i);
    expect(editorNote).not.toHaveAttribute("aria-hidden");
  });

  it("computes drag-reorder drop index from actual row midpoints when rows have variable heights", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    await user.click(screen.getByLabelText("Prioritize stats"));
    await user.selectOptions(screen.getByLabelText("Add priority"), "fire");

    const list = screen.getByRole("list", { name: "Stat priorities" });
    const rows = [...list.querySelectorAll<HTMLDivElement>(".priority-row")];
    expect(rows).toHaveLength(3);

    const rectMock = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 200,
        width: 200,
        height,
        x: 0,
        y: top,
        toJSON: () => ({})
      }) as DOMRect;

    vi.spyOn(list, "getBoundingClientRect").mockReturnValue(rectMock(0, 180));
    vi.spyOn(rows[0]!, "getBoundingClientRect").mockReturnValue(rectMock(0, 40));
    vi.spyOn(rows[1]!, "getBoundingClientRect").mockReturnValue(rectMock(40, 100));
    vi.spyOn(rows[2]!, "getBoundingClientRect").mockReturnValue(rectMock(140, 40));

    // With uniform rowHeight=40, clientY=85 would map to index 2; using row midpoints (20, 90, 160), 85 maps to index 1.
    fireEvent.pointerDown(rows[0]!, { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 50, clientY: 85 });
    fireEvent.pointerUp(document, { pointerId: 1, clientX: 50, clientY: 85 });

    await vi.waitFor(() => {
      const updated = [...list.querySelectorAll<HTMLDivElement>(".priority-row span")].map(
        (el) => el.textContent
      );
      expect(updated).toEqual(["Life", "Energy Shield", "Fire resistance"]);
    });
  });

  it("keeps filtered trade offers and upgradePlan prices when an earlier non-filter response resolves late", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);

    let resolveStaleSearch!: () => void;
    const wrappedApi = {
      ...ws,
      searchSlotListings: async (pid: string, key: string, force?: boolean) => {
        const snapshot = await ws.searchSlotListings(pid, key, force);
        return new Promise<Awaited<ReturnType<typeof ws.searchSlotListings>>>((resolve) => {
          resolveStaleSearch = () => resolve(snapshot);
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    expect(screen.getAllByTestId("trade-offer-name").map((el) => el.textContent)).toEqual([
      "Viper Band",
      "Dusk Loop"
    ]);

    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    await vi.waitFor(() => {
      expect(typeof resolveStaleSearch).toBe("function");
    });

    fireEvent.change(screen.getByLabelText("Max price in ex"), { target: { value: "25" } });
    await vi.waitFor(() => {
      expect(screen.queryAllByTestId("trade-offer-name")).toEqual([]);
    });

    await act(async () => {
      resolveStaleSearch();
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(screen.getByLabelText("Max price in ex")).toHaveValue(25);
      expect(screen.queryAllByTestId("trade-offer-name")).toEqual([]);
    });

    await user.click(screen.getByRole("button", { name: "Upgrade plan" }));
    const ringRow = await screen.findByRole("button", { name: /Ring 1 —/i });
    expect(within(ringRow).queryByText("28 ex")).not.toBeInTheDocument();
  });

  it("retains the active profile confirmed filter for rollback when switching profiles fails", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);
    const initial = await ws.searchSlotListings(profileId, "gear:Ring 1", true);
    await ws.saveSlotFilter(profileId, {
      ...initial.slotFilters["gear:Ring 1"]!,
      showFirst: "es"
    });
    await ws.createProfile({ name: "Alt Profile", league: "Standard" });
    await ws.selectProfile(profileId);

    const wrappedApi = {
      ...ws,
      selectProfile: async () => {
        throw new Error("Switch failed");
      },
      saveSlotFilter: async () => {
        throw new Error("Save failed");
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    expect(screen.getByLabelText("Show first")).toHaveValue("es");

    await user.selectOptions(
      screen.getByLabelText("Active character profile and league"),
      "Alt Profile · Standard"
    );
    expect(await screen.findByText("Switch failed")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "life" } });
    expect(await screen.findByText("Save failed")).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(screen.getByLabelText("Show first")).toHaveValue("es");
    });
  });

  it("allows typing multi-digit minimums above a required floor without coercing mid-typing", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Ring 1");

    const fireInput = screen.getByLabelText("Minimum Fire resistance %");
    expect(fireInput).toHaveValue(11);

    fireEvent.change(fireInput, { target: { value: "" } });
    expect(fireInput).toHaveValue(null);

    fireEvent.change(fireInput, { target: { value: "2" } });
    expect(fireInput).toHaveValue(2);

    fireEvent.change(fireInput, { target: { value: "24" } });
    expect(fireInput).toHaveValue(24);
    fireEvent.blur(fireInput);
    expect(fireInput).toHaveValue(24);

    fireEvent.change(fireInput, { target: { value: "" } });
    fireEvent.blur(fireInput);
    await vi.waitFor(() => {
      expect(fireInput).toHaveValue(11);
    });
  });

  it("resets the scoring worked example stat when switching to a slot without that stat", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.refreshMarketData(profileId, true);

    render(<App api={ws} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Ring 1");
    await user.click(screen.getByLabelText("Set points per stat"));

    fireEvent.change(screen.getByLabelText("Points per Strength"), { target: { value: "2" } });
    expect(screen.getByText(/10 Strength is worth 20 points/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Body Armour");
    await user.click(screen.getByLabelText("Set points per stat"));
    expect(screen.queryByText(/10 Strength is worth/i)).not.toBeInTheDocument();
    expect(screen.getByText(/10 Energy Shield is worth 5 points/i)).toBeInTheDocument();
  });

  it("supports standalone Mark Bought, Paste Item tab, Milestone Bundle collect-then-apply, Undo last, Revert, and Snapshot reconciliation", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-31T01:00:00.000Z");
    const mock = createMockTradeClient(() => now);
    const { ws } = createTestWorkspace(() => now, undefined, mock.client);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws.saveMilestoneBundle(profileId, {
      name: "Immortal defensive swap",
      notes: "Collect armour + jewel together at 160 Spirit.",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "jewel:26725", "passives:tree"]
    });
    await ws.refreshMarketData(profileId, true);

    render(<App api={ws} now={() => now} />);

    // 1. Standalone Mark Bought on Ring 1 via ListingDrawer
    await user.click(await screen.findByRole("button", { name: /Ring 1 —/i }));
    const ringDrawer = await screen.findByRole("dialog");
    expect(await within(ringDrawer).findByText("Viper Band")).toBeInTheDocument();
    expect(within(ringDrawer).getByText("Life")).toBeInTheDocument();
    expect(within(ringDrawer).getByText("+17")).toBeInTheDocument();
    await user.click(within(ringDrawer).getByRole("button", { name: /Mark Viper Band bought/i }));

    expect(await screen.findByText(/Viper Band bought · 1 unverified local change/i)).toBeInTheDocument();

    // Character view flags unverified local projection
    await user.click(screen.getByRole("button", { name: "Character" }));
    expect(await screen.findByText(/Unverified local projection/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upgrade plan" }));

    // 2. Open grouped Milestone Bundle drawer -> drill into Body Armour -> mark bought (collects without changing Spirit)
    await user.click(screen.getByRole("button", { name: /Immortal defensive swap/i }));
    const bundleDrawer = await screen.findByRole("dialog");
    expect(within(bundleDrawer).getByText(/0 of 3 pieces collected/i)).toBeInTheDocument();
    await user.click(
      within(bundleDrawer).getByRole("button", { name: /View listings, Body Armour/i })
    );

    expect(await within(bundleDrawer).findByText("Mirage Shroud")).toBeInTheDocument();
    expect(within(bundleDrawer).getByRole("button", { name: "Back" })).toBeInTheDocument();
    await user.click(within(bundleDrawer).getByRole("button", { name: /Mark Mirage Shroud bought/i }));

    // Drawer returns to bundle showing 1 of 3 collected; Spirit remains 130 in Character view
    expect(await within(bundleDrawer).findByText(/1 of 3 pieces collected/i)).toBeInTheDocument();
    await user.click(within(bundleDrawer).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Character" }));
    expect(await screen.findByText("130 / 160")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upgrade plan" }));

    // 3. Paste Item tab collects the Jewel bundle piece
    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const syncDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog).getByRole("tab", { name: "Paste Item" }));
    const pasteBox = within(syncDialog).getByLabelText("PoE 2 item block (Ctrl+C)");
    await user.click(pasteBox);
    await user.paste(
      "Item Class: Jewels\nRarity: Rare\nGale Prism\nEmerald\n--------\nItem Level: 80\n--------\n8% of Damage taken Recouped as Life"
    );
    expect(await within(syncDialog).findByText(/Gale Prism · Emerald/i)).toBeInTheDocument();
    await user.click(within(syncDialog).getByRole("button", { name: "Collect for Bundle" }));

    // Bundle drawer opens ready to apply together!
    const readyDrawer = await screen.findByRole("dialog");
    expect(await within(readyDrawer).findByText(/2 of 3 pieces collected/i)).toBeInTheDocument();
    await user.click(within(readyDrawer).getByRole("button", { name: /Apply set together/i }));

    expect(
      await within(screen.getByRole("main")).findByText(/Immortal defensive swap applied/i)
    ).toBeInTheDocument();

    // Verify projected Spirit jumped to 182 after Apply
    await user.click(screen.getByRole("button", { name: "Character" }));
    expect(await screen.findByText("182")).toBeInTheDocument();

    // 4. Undo last reverts apply -> Spirit back to 130 / 160
    await user.click(screen.getByRole("button", { name: "Undo last" }));
    expect(await screen.findByText("130 / 160")).toBeInTheDocument();

    // 5. Revert clears remaining local changes
    await user.click(screen.getByRole("button", { name: "Revert" }));
    await vi.waitFor(() => {
      expect(
        within(screen.getByRole("main")).queryByText(/unverified local change/i)
      ).not.toBeInTheDocument();
    });

    // 6. Trade editor shows purchased state with usable Slot picker after Mark Bought
    await user.click(screen.getByRole("button", { name: "Trade" }));
    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Ring 1");
    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    await user.click(await screen.findByRole("button", { name: /Mark Viper Band bought/i }));
    expect(await screen.findByRole("heading", { name: /Ring 1 complete/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Slot")).toBeInTheDocument();

    // 7. Sync PoB2 clears local changes after a fresh Snapshot
    await user.click(screen.getByRole("button", { name: "Back to upgrade plan" }));
    await importSnapshotViaModal(
      user,
      createDiffSnapshotPob2Xml({ spirit: 182, fireResist: 75, chaosResist: 50, str: 128, reqStr: 114 })
    );
    await vi.waitFor(() => {
      expect(
        within(screen.getByRole("main")).queryByText(/unverified local change/i)
      ).not.toBeInTheDocument();
    });
  });
});

describe("Setup Wizard", () => {
  it("opens on first run, masks optional drafts, and lets players skip and reopen Setup", async () => {
    const user = userEvent.setup();
    const { ws } = createTestWorkspace(() => new Date());
    const setup: SetupApi = {
      getSetupState: vi.fn<SetupApi["getSetupState"]>(async (refreshLeagues) => ({
        complete: false,
        secureStorage: true,
        leagues: refreshLeagues ? ["Current League", "Standard"] : [],
        pob2Directory: "",
        luaJitPath: "",
        credentials: { poeSession: "missing", discordWebhook: "missing" }
      })),
      saveSetup: vi.fn(() => ws.getWorkspaceState()),
      verifyPob2Installation: vi.fn(),
      testTradeConnection: vi.fn<SetupApi["testTradeConnection"]>(async () => ({ status: "ok", message: "Trade2 accepted your session." })),
      sendDiscordTest: vi.fn()
    };
    render(<App api={ws} setupApi={setup} />);

    const wizard = await screen.findByRole("dialog", { name: "Setup Wizard" });
    const step = within(wizard);
    const league = step.getByLabelText("Active PoE 2 Trade league");
    expect(league).toHaveValue("Dawn of the Hunt");
    const picker = await step.findByRole("combobox", { name: "Current leagues" });
    expect(within(picker).getByRole("option", { name: "Standard" })).toBeInTheDocument();
    await user.selectOptions(picker, "Current League");
    expect(league).toHaveValue("Current League");
    await user.clear(league);
    expect(step.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.type(league, "Private League");
    await user.click(step.getByRole("button", { name: "Next" }));
    const cookie = step.getByLabelText("POESESSID");
    expect(cookie).toHaveAttribute("type", "password");
    await user.type(cookie, "fixture-session");
    await user.click(step.getByRole("button", { name: "Show POESESSID" }));
    expect(cookie).toHaveAttribute("type", "text");
    await user.click(step.getByRole("button", { name: "Hide POESESSID" }));
    expect(cookie).toHaveAttribute("type", "password");
    await user.click(step.getByRole("button", { name: "Test Connection" }));
    expect(await step.findByText("Trade2 accepted your session.")).toBeVisible();
    expect(setup.testTradeConnection).toHaveBeenCalledWith("fixture-session");
    await user.click(step.getByRole("button", { name: "Skip for now" }));
    expect(step.getByLabelText("Discord webhook URL")).toHaveAttribute("type", "password");
    await user.click(step.getByRole("button", { name: "Back" }));
    expect(cookie).toHaveValue("");
    await user.click(step.getByRole("button", { name: "Next" }));
    await user.click(step.getByRole("button", { name: "Done" }));
    expect(setup.saveSetup).toHaveBeenCalledWith({
      profileId: (await ws.getWorkspaceState()).activeProfileId,
      league: "Private League", pob2Directory: "", luaJitPath: ""
    });
    await user.click(screen.getByRole("button", { name: "Setup" }));
    expect(await screen.findByRole("dialog", { name: "Setup Wizard" })).toBeVisible();
  });

  it("applies a market refresh still in flight after Setup saves the same league", async () => {
    const user = userEvent.setup();
    const { ws } = createTestWorkspace(() => new Date());
    const refreshMarketData = ws.refreshMarketData.bind(ws);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(ws, "refreshMarketData").mockImplementation(async (...args) => {
      await gate;
      return refreshMarketData(...args);
    });
    const setup: SetupApi = {
      getSetupState: vi.fn<SetupApi["getSetupState"]>(async () => ({
        complete: false,
        secureStorage: true,
        leagues: [],
        pob2Directory: "",
        luaJitPath: "",
        credentials: { poeSession: "missing", discordWebhook: "missing" }
      })),
      saveSetup: vi.fn(() => ws.getWorkspaceState()),
      verifyPob2Installation: vi.fn(),
      testTradeConnection: vi.fn(),
      sendDiscordTest: vi.fn()
    };
    render(<App api={ws} setupApi={setup} />);

    const step = within(await screen.findByRole("dialog", { name: "Setup Wizard" }));
    await user.click(step.getByRole("button", { name: "Next" }));
    await user.click(step.getByRole("button", { name: "Skip for now" }));
    await user.click(step.getByRole("button", { name: "Done" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Setup Wizard" })).not.toBeInTheDocument());
    release();

    expect(await screen.findByText("1 Div = 85 ex")).toBeVisible();
  });

  it("skips replacement drafts but keeps explicit removals of saved credentials", async () => {
    const user = userEvent.setup();
    const { ws } = createTestWorkspace(() => new Date());
    const saveSetup = vi.fn<SetupApi["saveSetup"]>(() => ws.getWorkspaceState());
    const setup: SetupApi = {
      getSetupState: vi.fn<SetupApi["getSetupState"]>(async () => ({
        complete: true,
        secureStorage: true,
        leagues: [],
        pob2Directory: "",
        luaJitPath: "",
        credentials: { poeSession: "stored", discordWebhook: "stored" }
      })),
      saveSetup,
      verifyPob2Installation: vi.fn(),
      testTradeConnection: vi.fn(),
      sendDiscordTest: vi.fn()
    };
    render(<App api={ws} setupApi={setup} />);
    const openWizard = async () => {
      const button = await screen.findByRole("button", { name: "Setup" });
      await vi.waitFor(() => expect(button).toBeEnabled());
      await user.click(button);
      return within(await screen.findByRole("dialog", { name: "Setup Wizard" }));
    };

    let step = await openWizard();
    await user.click(step.getByRole("button", { name: "Next" }));
    await user.type(step.getByLabelText("POESESSID"), "unsaved-session");
    await user.click(step.getByRole("button", { name: "Skip for now" }));
    await user.type(step.getByLabelText("Discord webhook URL"), "unsaved-webhook");
    await user.click(step.getByRole("button", { name: "Skip Discord" }));
    expect(saveSetup.mock.lastCall?.[0]).not.toHaveProperty("poeSession");
    expect(saveSetup.mock.lastCall?.[0]).not.toHaveProperty("discordWebhook");

    step = await openWizard();
    await user.click(step.getByRole("button", { name: "Next" }));
    await user.click(step.getByRole("checkbox", { name: "Remove saved credential" }));
    await user.click(step.getByRole("button", { name: "Skip for now" }));
    await user.click(step.getByRole("checkbox", { name: "Remove saved credential" }));
    await user.click(step.getByRole("button", { name: "Skip Discord" }));
    expect(saveSetup.mock.lastCall?.[0]).toMatchObject({ poeSession: null, discordWebhook: null });
  });
});

it("shows arriving Live Alerts and records a purchased alert through the existing workspace flow", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
  await ws.saveTargetBuild(profileId, { rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: "" });
  const workspace = await ws.getWorkspaceState();
  const offer = createMockTradeClient(() => new Date());
  const result = await offer.client.searchSlot("Standard", { query: {} }, null);
  let state: LiveAlertsState = {
    profileId: workspace.activeProfileId, session: "expired", activeCount: 0,
    unreadCount: 0, paused: false, settings: { maxWatches: 6, chime: false }, pausedKeys: [], alerts: []
  };
  let receive: ((update: LiveAlertsUpdate) => void) | undefined;
  const alerts: LiveAlertsApi = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: (callback) => { receive = callback; return () => { receive = undefined; }; },
    saveLiveAlertSettings: vi.fn(async (settings) => (state = { ...state, settings })),
    markLiveAlertsRead: vi.fn(async () => (state = { ...state, unreadCount: 0 })),
    dismissLiveAlert: vi.fn(async () => (state = { ...state, alerts: [] })),
    markLiveAlertBought: vi.fn(async () => workspace),
    resumeLiveWatch: vi.fn(async () => state),
    resumeAllLiveWatches: vi.fn(async () => state)
  };
  render(<App api={ws} liveAlertsApi={alerts} />);
  const bell = await screen.findByRole("button", { name: "Live Alerts" });
  act(() => {
    state = {
      ...state, unreadCount: 1,
      alerts: [{ id: "live-1", upgradeKey: "gear:Ring 1", slot: "Ring 1",
        createdAt: new Date().toISOString(), unread: true, statChanges: [], offer: result.offers[0]! }]
    };
    receive?.({ state, deliveredAlertId: "live-1" });
  });
  expect(bell).toHaveAccessibleName("Live Alerts, 1 unread");
  await user.click(bell);
  const drawer = within(await screen.findByRole("dialog", { name: "Live Alerts" }));
  expect(drawer.getByText(/Session expired/)).toBeVisible();
  expect(drawer.getByRole("link", { name: "Open on Trade2" })).toBeVisible();
  await user.selectOptions(drawer.getByLabelText("Watch limit"), "12");
  expect(alerts.saveLiveAlertSettings).toHaveBeenCalledWith({ maxWatches: 12, chime: false });
  await user.click(drawer.getByRole("button", { name: "Mark Bought" }));
  expect(alerts.markLiveAlertBought).toHaveBeenCalledWith("live-1");
});

it("surfaces an expired Trade2 session outside the drawer and opens the Setup Wizard", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const workspace = await ws.getWorkspaceState();
  const state: LiveAlertsState = {
    profileId: workspace.activeProfileId, session: "expired", activeCount: 0,
    unreadCount: 0, paused: false, settings: { maxWatches: 6, chime: false }, pausedKeys: [], alerts: []
  };
  const alerts = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: () => () => {}
  } as unknown as LiveAlertsApi;
  const setup = {
    getSetupState: async () => ({
      complete: true, secureStorage: true, leagues: [], pob2Directory: "", luaJitPath: "",
      credentials: { poeSession: "saved", discordWebhook: "missing" }
    })
  } as unknown as SetupApi;
  render(<App api={ws} setupApi={setup} liveAlertsApi={alerts} />);
  const notice = await screen.findByText(/Trade2 session expired/);
  expect(notice).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Open Setup Wizard" }));
  expect(await screen.findByRole("dialog", { name: "Setup Wizard" })).toBeVisible();
});

it("keeps an alert for a manually completed slot but withdraws Mark Bought", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
  await ws.saveTargetBuild(profileId, { rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: "" });
  await ws.completeUpgradeStep(profileId, "gear:Ring 1");
  const offer = (await createMockTradeClient(() => new Date()).client.searchSlot("Standard", { query: {} }, null)).offers[0]!;
  const state: LiveAlertsState = {
    profileId, session: "ready", activeCount: 0, unreadCount: 0, paused: false,
    settings: { maxWatches: 6, chime: false }, pausedKeys: [],
    alerts: [{ id: "live-1", upgradeKey: "gear:Ring 1", slot: "Ring 1",
      createdAt: new Date().toISOString(), unread: false, statChanges: [], offer }]
  };
  const alerts = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: () => () => {},
    markLiveAlertsRead: async () => state
  } as unknown as LiveAlertsApi;
  render(<App api={ws} liveAlertsApi={alerts} />);
  await user.click(await screen.findByRole("button", { name: "Live Alerts" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Live Alerts" }));
  expect(await drawer.findByRole("link", { name: "Open on Trade2" })).toBeVisible();
  expect(drawer.getByText(/not waiting for an upgrade/)).toBeVisible();
  expect(drawer.queryByRole("button", { name: "Mark Bought" })).not.toBeInTheDocument();
});

it("shows when tray pause suppresses all watches and lets the user resume from the drawer", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  let state: LiveAlertsState = {
    profileId, session: "ready", activeCount: 0, unreadCount: 0, paused: true,
    settings: { maxWatches: 6, chime: false }, pausedKeys: [], alerts: []
  };
  let receive: ((update: LiveAlertsUpdate) => void) | undefined;
  const alerts: LiveAlertsApi = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: (callback) => { receive = callback; return () => { receive = undefined; }; },
    saveLiveAlertSettings: vi.fn(async (settings) => (state = { ...state, settings })),
    markLiveAlertsRead: vi.fn(async () => state),
    dismissLiveAlert: vi.fn(async () => state),
    markLiveAlertBought: vi.fn(async () => ws.getWorkspaceState()),
    resumeLiveWatch: vi.fn(async () => state),
    resumeAllLiveWatches: vi.fn(async () => {
      state = { ...state, paused: false };
      receive?.({ state });
      return state;
    })
  };
  render(<App api={ws} liveAlertsApi={alerts} />);
  await user.click(await screen.findByRole("button", { name: "Live Alerts" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Live Alerts" }));
  const summary = drawer.getByText("0 of 6 watches active (paused)");
  expect(summary).toBeVisible();
  expect(drawer.getByText(/paused for this session from the system tray/i)).toBeVisible();
  expect(drawer.getByText(/Saved slot watch settings are unchanged/i)).toBeVisible();
  await user.click(drawer.getByRole("button", { name: "Resume All Watches" }));
  expect(alerts.resumeAllLiveWatches).toHaveBeenCalledOnce();
  expect(alerts.saveLiveAlertSettings).not.toHaveBeenCalled();
  expect(alerts.resumeLiveWatch).not.toHaveBeenCalled();
  expect(drawer.getByText("0 of 6 watches active")).toBeVisible();
  expect(drawer.queryByText(/paused for this session from the system tray/i)).not.toBeInTheDocument();
  expect(summary).toHaveFocus();
});

it("shows verified finalist deltas and copies PoB2 text independently of verification availability", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const { activeProfileId } = await ws.getWorkspaceState();
  const imported = await ws.importSnapshot(activeProfileId, createDiffSnapshotPob2Xml());
  if (!imported.ok) throw new Error(imported.error.message);
  const { client } = createMockTradeClient(() => new Date());
  const offers = (await client.searchSlot("Standard", { query: {} }, null)).offers.slice(0, 1);
  const itemText = "Rarity: RARE\nViper Band\nRuby Ring\nImplicits: 1\n+15% to Fire Resistance";
  offers[0]!.pob2Text = itemText;
  const verify = vi.fn(async () => ({
    status: "ok" as const, skipped: 0,
    listings: [{
      offerId: offers[0]!.id, itemText,
      deltas: { dps: 1234, ehp: 5, fire: 6, cold: 0, lightning: 0, chaos: 0, str: 2, dex: 0, int: 0, spirit: -3 }
    }]
  }));
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  try {
    const panel = (key: string, snapshot = imported.snapshot) => <OfferSelectionPanel
      offers={offers} snapshot={snapshot} filter={null} upgradeKey={key} selectionName="verify-test"
      selectedOfferId={offers[0]!.id} onSelectOffer={vi.fn()} isBundleMember busy={false}
      onMarkBought={vi.fn()} onVerifyFinalists={verify}
    />;
    const estimateNote = "These gains apply when you equip the full set.";
    const verifiedNote = "Verified for this piece alone against your Snapshot. Marking bought collects it for the Milestone Bundle. Apply the set together to equip it.";
    const rendered = render(panel("gear:Ring 2"));
    expect(screen.getByText(estimateNote)).toBeVisible();
    expect(screen.queryByText(verifiedNote)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy Item for PoB2" }));
    expect(writeText).toHaveBeenCalledWith(itemText);
    await user.click(screen.getByRole("button", { name: "Verify finalists" }));
    expect(await screen.findByText(/^Verified by PoB2/)).toBeVisible();
    expect(screen.getByText("+1,234 DPS")).toBeVisible();
    expect(screen.getByText(verifiedNote)).toBeVisible();
    expect(screen.queryByText(estimateNote)).not.toBeInTheDocument();
    expect(verify).toHaveBeenCalledWith(imported.snapshot.id, "gear:Ring 2");
    rendered.rerender(panel("gear:Ring 1"));
    expect(screen.queryByText(/^Verified by PoB2/)).not.toBeInTheDocument();
  } finally {
    writeText.mockRestore();
  }
});

it("does not copy an estimated item when PoB2 text is unavailable", async () => {
  const user = userEvent.setup();
  const { client } = createMockTradeClient(() => new Date());
  const offer = (await client.searchSlot("Standard", { query: {} }, null)).offers[0]!;
  const { CopyPob2ItemButton } = await import("../../src/renderer/views/Pob2ListingControls");
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  try {
    render(<CopyPob2ItemButton offer={{ ...offer, pob2Text: undefined }} />);
    const button = screen.getByRole("button", { name: "Copy Item for PoB2" });
    expect(button).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Copy for PoB2 unavailable");
    await user.click(button);
    expect(writeText).not.toHaveBeenCalled();
  } finally {
    writeText.mockRestore();
  }
});

it.each(["slot", "Snapshot"])("discards a pending result after a %s changes away and back", async (change) => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const { activeProfileId } = await ws.getWorkspaceState();
  const imported = await ws.importSnapshot(activeProfileId, createDiffSnapshotPob2Xml());
  if (!imported.ok) throw new Error(imported.error.message);
  const { client } = createMockTradeClient(() => new Date());
  const offer = { ...(await client.searchSlot("Standard", { query: {} }, null)).offers[0]!, pob2Text: "ring" };
  let finish!: (value: { status: "ok"; skipped: number; listings: Array<{ offerId: string; itemText: string; deltas: { dps: number; ehp: number; fire: number; cold: number; lightning: number; chaos: number; str: number; dex: number; int: number; spirit: number } }> }) => void;
  const verify = () => new Promise<Parameters<typeof finish>[0]>((resolve) => { finish = resolve; });
  const panel = (other: boolean) => <OfferSelectionPanel offers={[offer]} filter={null}
    snapshot={other && change === "Snapshot" ? { ...imported.snapshot, id: "another" } : imported.snapshot}
    upgradeKey={other && change === "slot" ? "gear:Ring 2" : "gear:Ring 1"}
    selectionName="test" selectedOfferId={offer.id} onSelectOffer={() => {}} isBundleMember={false}
    busy={false} onMarkBought={() => {}} onVerifyFinalists={verify} />;
  const rendered = render(panel(false));
  await user.click(screen.getByRole("button", { name: "Verify finalists" }));
  rendered.rerender(panel(true));
  rendered.rerender(panel(false));
  await act(async () => finish({ status: "ok", skipped: 0, listings: [{ offerId: offer.id, itemText: "ring", deltas: { dps: 10, ehp: 0, fire: 0, cold: 0, lightning: 0, chaos: 0, str: 0, dex: 0, int: 0, spirit: 0 } }] }));
  expect(screen.queryByText(/^Verified by PoB2/)).not.toBeInTheDocument();
});

it("previews, copies, saves and imports a Guide Preset from the planner", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  await ws.saveTargetBuild(profileId, {
    rawInput: createTargetBuildPob2Xml(), title: "Shared guide",
    guideNotes: "Collect the ring.", guideUrl: "https://example.com/guide"
  });
  const raw = await ws.exportGuidePreset(profileId);
  if (!raw) throw new Error("Expected a Guide Preset");
  const files = { open: vi.fn(async () => raw), save: vi.fn(async () => true) };
  render(<App api={ws} guidePresetFiles={files} />);

  await user.click(await screen.findByRole("button", { name: "Preset" }));
  const modal = within(await screen.findByRole("dialog", { name: "Guide Preset" }));
  expect(modal.getByText("Included")).toBeVisible();
  expect(modal.getByText("Never Exported")).toBeVisible();
  expect(await modal.findByDisplayValue(/"schemaVersion": 1/)).toHaveValue(raw);
  await user.click(modal.getByRole("button", { name: "Copy JSON" }));
  expect(await navigator.clipboard.readText()).toBe(raw);
  await user.click(modal.getByRole("button", { name: "Save JSON" }));
  expect(files.save).toHaveBeenCalledWith(raw);

  fireEvent.change(modal.getByLabelText("Preset JSON to import"), { target: { value: "{" } });
  await user.click(modal.getByRole("button", { name: "Review import" }));
  expect(modal.getByText(/replace the Target Build/i)).toBeVisible();
  await user.click(modal.getByRole("button", { name: "Confirm import" }));
  expect(await modal.findByRole("alert")).toHaveTextContent("valid JSON");
  expect((await ws.getWorkspaceState()).activeTargetBuild?.title).toBe("Shared guide");

  await user.click(modal.getByRole("button", { name: "Open JSON file" }));
  await user.selectOptions(modal.getByLabelText("Import into"), "new");
  await user.type(modal.getByLabelText("New profile name"), "Friend");
  await user.click(modal.getByRole("button", { name: "Review import" }));
  await user.click(modal.getByRole("button", { name: "Confirm import" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Guide Preset imported");
  expect((await ws.getWorkspaceState()).profiles).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "Friend", snapshotCount: 0 })
  ]));
});

it("shows connecting count and lastError in LiveAlertsDrawer and hides them when paused or cleared", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  let state: LiveAlertsState = {
    profileId, session: "ready", activeCount: 0, pendingCount: 1,
    lastError: "Trade2 rate limit (HTTP 429). Retrying in 2m.",
    unreadCount: 0, paused: false, settings: { maxWatches: 6, chime: false }, pausedKeys: [], alerts: []
  };
  let receive: ((update: LiveAlertsUpdate) => void) | undefined;
  const alerts: LiveAlertsApi = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: (callback) => { receive = callback; return () => { receive = undefined; }; },
    saveLiveAlertSettings: vi.fn(async (settings) => (state = { ...state, settings })),
    markLiveAlertsRead: vi.fn(async () => state),
    dismissLiveAlert: vi.fn(async () => state),
    markLiveAlertBought: vi.fn(async () => ws.getWorkspaceState()),
    resumeLiveWatch: vi.fn(async () => state),
    resumeAllLiveWatches: vi.fn(async () => state)
  };
  render(<App api={ws} liveAlertsApi={alerts} />);
  await user.click(await screen.findByRole("button", { name: "Live Alerts" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Live Alerts" }));
  expect(drawer.getByText("0 of 6 watches active (1 connecting…)")).toBeVisible();
  expect(drawer.getByRole("alert")).toHaveTextContent("Trade2 rate limit (HTTP 429). Retrying in 2m.");

  act(() => {
    state = { ...state, paused: true };
    receive?.({ state });
  });
  expect(drawer.getByText("0 of 6 watches active (paused)")).toBeVisible();
  expect(drawer.queryByText(/Retrying in 2m/)).not.toBeInTheDocument();

  act(() => {
    state = { ...state, paused: false, pendingCount: 0, activeCount: 1, lastError: undefined };
    receive?.({ state });
  });
  expect(drawer.getByText("1 of 6 watches active")).toBeVisible();
  expect(drawer.queryByRole("alert")).not.toBeInTheDocument();

  act(() => {
    state = {
      ...state,
      alerts: [{
        id: "alert-div-1",
        upgradeKey: "gear:Ring 1",
        slot: "Ring 1",
        createdAt: new Date().toISOString(),
        statChanges: [],
        unread: true,
        offer: {
          id: "div-listing",
          name: "Divine Band",
          baseType: "Ruby Ring",
          seller: "seller#1",
          priceAmount: 1,
          priceCurrency: "divine",
          normalizedPriceEx: null,
          itemLevel: 80,
          openSockets: 0,
          corrupted: false,
          inPerson: false,
          iconUrl: null,
          mods: { life: 60 },
          modLines: ["+60 to maximum Life"],
          dpsDelta: null,
          ehpDelta: null,
          score: 30,
          whisper: "",
          tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/search-id"
        }
      }]
    };
    receive?.({ state });
  });
  expect(drawer.getByText("1 div · 30 estimated points")).toBeVisible();
});

it("strips Electron IPC invocation prefix from Trade2 search errors", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
  await ws.saveTargetBuild(profileId, { rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: "" });
  const failingApi = {
    ...ws,
    searchSlotListings: vi.fn(async () => {
      throw new Error("Error invoking remote method 'planner:search-slot-listings': Error: Trade2 fetch failed (ECONNRESET)");
    })
  };
  render(<App api={failingApi} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.click(await screen.findByRole("button", { name: "Search Trade2" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Trade2 fetch failed (ECONNRESET)");
  expect(alert).not.toHaveTextContent("Error invoking remote method");
});

it.each([
  [
    "TradeRateLimitError",
    'Trade2 rate limit exceeded for "fetch". Try again in 10m.'
  ],
  [
    "TradeAuthError",
    "Trade2 rejected your session (HTTP 401). Update POESESSID in Setup Wizard."
  ]
])("strips %s class prefix from Electron IPC search errors", async (errorClass, body) => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
  await ws.saveTargetBuild(profileId, { rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: "" });
  const failingApi = {
    ...ws,
    searchSlotListings: vi.fn(async () => {
      throw new Error(`Error invoking remote method 'planner:search-slot-listings': ${errorClass}: ${body}`);
    })
  };
  render(<App api={failingApi} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.click(await screen.findByRole("button", { name: "Search Trade2" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(body);
  expect(alert).not.toHaveTextContent(errorClass);
  expect(alert).not.toHaveTextContent("Error invoking remote method");
});

it("shows Cloudflare verification banner and drawer action and triggers openTradeSession", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  const profileId = (await ws.getWorkspaceState()).activeProfileId;
  const openTradeSession = vi.fn<NonNullable<SetupApi["openTradeSession"]>>(async () => ({
    status: "ok",
    message: "Trade2 accepted your browser session."
  }));
  const setup: SetupApi = {
    getSetupState: vi.fn<SetupApi["getSetupState"]>(async () => ({
      complete: true,
      secureStorage: true,
      leagues: ["Standard"],
      pob2Directory: "",
      luaJitPath: "",
      credentials: { poeSession: "missing", discordWebhook: "missing" },
      tradeBrowserSession: false
    })),
    saveSetup: vi.fn(() => ws.getWorkspaceState()),
    verifyPob2Installation: vi.fn(),
    testTradeConnection: vi.fn(),
    sendDiscordTest: vi.fn(),
    openTradeSession
  };
  const state: LiveAlertsState = {
    profileId,
    session: "challenge",
    activeCount: 0,
    unreadCount: 0,
    paused: false,
    settings: { maxWatches: 6, chime: false },
    pausedKeys: [],
    alerts: []
  };
  const alerts: LiveAlertsApi = {
    getLiveAlerts: async () => state,
    subscribeLiveAlerts: () => () => undefined,
    saveLiveAlertSettings: vi.fn(async () => state),
    markLiveAlertsRead: vi.fn(async () => state),
    dismissLiveAlert: vi.fn(async () => state),
    markLiveAlertBought: vi.fn(async () => ws.getWorkspaceState()),
    resumeLiveWatch: vi.fn(async () => state),
    resumeAllLiveWatches: vi.fn(async () => state)
  };

  render(<App api={ws} setupApi={setup} liveAlertsApi={alerts} />);
  const banner = await screen.findByRole("alert");
  expect(banner).toHaveTextContent("Cloudflare verification");
  await user.click(within(banner).getByRole("button", { name: "Verify Trade2 Session" }));
  expect(openTradeSession).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", { name: "Live Alerts" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Live Alerts" }));
  expect(drawer.getByRole("alert")).toHaveTextContent("Cloudflare verification");
  await user.click(drawer.getByRole("button", { name: "Verify Trade2 Session" }));
  expect(openTradeSession).toHaveBeenCalledTimes(2);
});

it("refreshes tradeBrowserSession in SetupWizard when openTradeSession returns unavailable", async () => {
  const user = userEvent.setup();
  const { ws } = createTestWorkspace(() => new Date());
  let signedIn = false;
  const setup: SetupApi = {
    getSetupState: vi.fn<SetupApi["getSetupState"]>(async () => ({
      complete: true,
      secureStorage: true,
      leagues: ["Standard"],
      pob2Directory: "",
      luaJitPath: "",
      credentials: { poeSession: "missing", discordWebhook: "missing" },
      tradeBrowserSession: signedIn
    })),
    saveSetup: vi.fn(() => ws.getWorkspaceState()),
    verifyPob2Installation: vi.fn(),
    testTradeConnection: vi.fn(),
    sendDiscordTest: vi.fn(),
    openTradeSession: vi.fn<NonNullable<SetupApi["openTradeSession"]>>(async () => {
      signedIn = true;
      return {
        status: "unavailable",
        message: "Trade2 requires Cloudflare verification. Click Sign in & Verify Trade2."
      };
    }),
    clearTradeSession: vi.fn<NonNullable<SetupApi["clearTradeSession"]>>(async () => {
      signedIn = false;
      return {
        complete: true,
        secureStorage: true,
        leagues: ["Standard"],
        pob2Directory: "",
        luaJitPath: "",
        credentials: { poeSession: "missing", discordWebhook: "missing" },
        tradeBrowserSession: false
      };
    })
  };

  render(<App api={ws} setupApi={setup} />);
  const setupButton = await screen.findByRole("button", { name: "Setup" });
  await vi.waitFor(() => expect(setupButton).toBeEnabled());
  await user.click(setupButton);
  const dialog = within(await screen.findByRole("dialog", { name: "Setup Wizard" }));
  await user.click(dialog.getByRole("button", { name: "Next" }));
  expect(dialog.getByRole("button", { name: "Sign in & Verify Trade2" })).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();

  await user.click(dialog.getByRole("button", { name: "Sign in & Verify Trade2" }));
  expect(await dialog.findByRole("button", { name: "Verify Trade2 Session" })).toBeVisible();
  expect(dialog.getByRole("button", { name: "Sign out" })).toBeVisible();
  expect(dialog.getByRole("alert")).toHaveTextContent("Cloudflare verification");
});

it("lets players switch Max price currency to div with equivalent ex conversion and toggle exact currency matching", async () => {
  const user = userEvent.setup();
  const now = new Date("2027-01-02T00:00:00.000Z");
  const mock = createMockTradeClient(() => now);
  const { ws } = createTestWorkspace(() => now, undefined, mock.client);
  const profileId = (await ws.getWorkspaceState()).activeProfileId;

  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 }));
  await ws.saveTargetBuild(profileId, {
    rawInput: createTargetBuildPob2Xml(),
    guideUrl: "",
    guideNotes: ""
  });
  await ws.refreshMarketData(profileId, true);

  render(<App api={ws} now={() => now} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.selectOptions(screen.getByLabelText("Slot"), "gear:Ring 1");

  const priceInput = screen.getByLabelText("Max price in ex");
  fireEvent.change(priceInput, { target: { value: "2" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]?.maxPriceEx).toBe(2);
  });

  await user.selectOptions(screen.getByLabelText("Max price currency"), "divine");
  expect(await screen.findByText(/≈ 170 ex \(1 div = 85 ex\)/)).toBeVisible();

  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]).toMatchObject({
      maxPriceCurrency: "divine",
      maxPriceAmount: 2,
      maxPriceEx: 170
    });
  });

  const equivBox = screen.getByLabelText("Match equivalent cost in other currencies");
  expect(equivBox).toBeChecked();
  await user.click(equivBox);
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]?.maxPriceEquivalent).toBe(false);
  });

  await user.click(screen.getByLabelText("Watch Ring 1 for matches"));
  fireEvent.change(screen.getByLabelText("Max price in div"), { target: { value: "0" } });
  expect(await screen.findByText(/≈ 0 ex \(1 div = 85 ex\)/)).toBeVisible();
  expect(await screen.findByText(/Set a max price above 0 div to activate this watch\./)).toBeVisible();

  fireEvent.change(screen.getByLabelText("Max price in div"), { target: { value: "20000" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]).toMatchObject({
      maxPriceCurrency: "divine",
      maxPriceAmount: 11764.7,
      maxPriceEx: 999999.5
    });
  });

  await user.selectOptions(screen.getByLabelText("Max price currency"), "exalted");
  fireEvent.change(screen.getByLabelText("Max price in ex"), { target: { value: "50000" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]).toMatchObject({
      maxPriceCurrency: "exalted",
      maxPriceAmount: 50000,
      maxPriceEx: 50000
    });
  });
  await user.selectOptions(screen.getByLabelText("Max price currency"), "divine");
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]).toMatchObject({
      maxPriceCurrency: "divine",
      maxPriceAmount: 11764.7,
      maxPriceEx: 999999.5
    });
  });
});

it("lets players search, add, set minimum, and remove custom Trade2 affix filters", async () => {
  const user = userEvent.setup();
  const now = new Date("2027-01-02T00:00:00.000Z");
  const mock = createMockTradeClient(() => now);
  const { ws } = createTestWorkspace(() => now, undefined, mock.client);
  const profileId = (await ws.getWorkspaceState()).activeProfileId;

  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 }));
  await ws.saveTargetBuild(profileId, {
    rawInput: createTargetBuildPob2Xml(),
    guideUrl: "",
    guideNotes: ""
  });
  await ws.refreshMarketData(profileId, true);

  const wrappedApi = {
    ...ws,
    searchTradeStats: vi.fn(async (query: string) =>
      query.toLowerCase().includes("whirling")
        ? [{ id: "explicit.stat_448592698|279", text: "+# to Level of all Whirling Blades Skills", type: "explicit" }]
        : []
    )
  };

  render(<App api={wrappedApi} now={() => now} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.selectOptions(screen.getByLabelText("Slot"), "gear:Ring 1");

  await user.type(screen.getByLabelText("Add affix filter"), "whirling");
  const suggestion = await screen.findByRole("button", {
    name: "+ +# to Level of all Whirling Blades Skills"
  });
  await user.click(suggestion);

  const minInput = await screen.findByLabelText("Minimum +# to Level of all Whirling Blades Skills");
  fireEvent.change(minInput, { target: { value: "2" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]?.customAffixes).toEqual([
      {
        statId: "explicit.stat_448592698|279",
        text: "+# to Level of all Whirling Blades Skills",
        min: 2,
        fromTarget: false
      }
    ]);
  });

  await user.click(screen.getByRole("button", { name: "Remove +# to Level of all Whirling Blades Skills" }));
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["gear:Ring 1"]?.customAffixes).toEqual([]);
  });
});

it("keeps untouched derived Target PoB2 affixes linked across unrelated saves and clears fromTarget on edit", async () => {
  const user = userEvent.setup();
  const now = new Date("2027-01-02T00:00:00.000Z");
  const mock = createMockTradeClient(() => now);
  const catalogClient = {
    ...mock.client,
    syncCatalog: vi.fn(async () => ({
      fetchedAt: now().toISOString(),
      leagues: ["Dawn of the Hunt", "Standard"],
      stats: [
        { id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" },
        { id: "explicit.stat_str", text: "+# to Strength", type: "explicit" },
        { id: "explicit.stat_spirit", text: "+# to Spirit", type: "explicit" },
        {
          id: "explicit.stat_448592698|279",
          text: "+# to Level of all Whirling Blades Skills",
          type: "explicit"
        }
      ],
      itemBases: ["Ruby Ring", "Prismatic Ring", "Sleek Jacket", "Diamond"]
    }))
  } as unknown as Trade2Client;
  const { ws } = createTestWorkspace(() => now, undefined, catalogClient);
  const profileId = (await ws.getWorkspaceState()).activeProfileId;

  const targetWithPrism = (level: number) =>
    createTargetBuildPob2Xml().replace(
      /Rarity: RARE\nImmortal Recoup\nEmerald\nImplicits: 0\n12% of Damage Taken Recouped as Life\n\+10% increased Attack Speed\n\+14% increased Critical Hit Chance/,
      `Rarity: UNIQUE\nPrism of Belief\nDiamond\nImplicits: 0\n+${level} to Level of all Whirling Blades Skills`
    );

  await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 }));
  await ws.saveTargetBuild(profileId, {
    rawInput: targetWithPrism(2),
    guideUrl: "",
    guideNotes: ""
  });
  await ws.refreshMarketData(profileId, true);

  render(<App api={ws} now={() => now} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.selectOptions(screen.getByLabelText("Slot"), "jewel:26725");

  const maxPriceInput = await screen.findByLabelText("Max price in ex");
  fireEvent.change(maxPriceInput, { target: { value: "50" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["jewel:26725"]?.maxPriceEx).toBe(50);
  });

  await ws.saveTargetBuild(profileId, {
    rawInput: targetWithPrism(3),
    guideUrl: "",
    guideNotes: ""
  });
  expect((await ws.getWorkspaceState()).slotFilters["jewel:26725"]?.customAffixes).toEqual([
    {
      statId: "explicit.stat_448592698|279",
      text: "+# to Level of all Whirling Blades Skills",
      min: 3,
      fromTarget: true
    }
  ]);

  cleanup();
  render(<App api={ws} now={() => now} />);
  await user.click(await screen.findByRole("button", { name: "Trade" }));
  await user.selectOptions(screen.getByLabelText("Slot"), "jewel:26725");
  const minInput = await screen.findByLabelText("Minimum +# to Level of all Whirling Blades Skills");
  fireEvent.change(minInput, { target: { value: "4" } });
  await vi.waitFor(async () => {
    const state = await ws.getWorkspaceState();
    expect(state.slotFilters["jewel:26725"]?.customAffixes).toEqual([
      {
        statId: "explicit.stat_448592698|279",
        text: "+# to Level of all Whirling Blades Skills",
        min: 4,
        fromTarget: false
      }
    ]);
  });

  await ws.saveTargetBuild(profileId, {
    rawInput: targetWithPrism(1),
    guideUrl: "",
    guideNotes: ""
  });
  expect((await ws.getWorkspaceState()).slotFilters["jewel:26725"]?.customAffixes).toEqual([
    {
      statId: "explicit.stat_448592698|279",
      text: "+# to Level of all Whirling Blades Skills",
      min: 4,
      fromTarget: false
    }
  ]);
});
