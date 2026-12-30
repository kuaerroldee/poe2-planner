// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Trade2Client, TradeListingOffer } from "../../src/core/trade";
import { openPlannerWorkspace, type PlannerWorkspace } from "../../src/main/workspace";
import { App } from "../../src/renderer/App";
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
    await screen.findByRole("heading", { name: "Next upgrade" });

    // Open Ring 1 listings from Up next (Amulet and Ring 1 both tie as cap-fix; Amulet sorts first alphabetically).
    await user.click(screen.getByRole("button", { name: /Ring 1 —/i }));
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
    await screen.findByRole("heading", { name: "Next upgrade" });

    const writeTextSpy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Clipboard denied"));

    await user.click(screen.getByRole("button", { name: /Ring 1 —/i }));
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
    const pendingResolvers: Array<() => void> = [];
    const wrappedApi = {
      ...ws,
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        savedPayloads.push({
          includeInPerson: filter.includeInPerson,
          showFirst: filter.showFirst,
          minItemLevel: filter.minItemLevel,
          maxPriceEx: filter.maxPriceEx
        });
        const nextState = await ws.saveSlotFilter(pid, filter);
        await new Promise<void>((resolve) => {
          pendingResolvers.push(resolve);
        });
        return nextState;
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

    await act(async () => {
      while (pendingResolvers.length > 0) {
        pendingResolvers.shift()?.();
      }
      await Promise.resolve();
    });

    expect(screen.getByLabelText("Include In-Person listings")).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("es");

    fireEvent.change(screen.getByLabelText("Minimum item level"), { target: { value: "999" } });
    fireEvent.change(screen.getByLabelText("Max price in ex"), { target: { value: "99999999" } });

    await vi.waitFor(() => {
      expect(savedPayloads.length).toBe(4);
    });
    expect(savedPayloads[3]).toMatchObject({ minItemLevel: 100, maxPriceEx: 1_000_000 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => {
      while (pendingResolvers.length > 0) {
        pendingResolvers.shift()?.();
      }
      await Promise.resolve();
    });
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

  it("preserves optimistic filters across in-flight non-filter responses, failed profile creation, and rolls back failed saves to the last server-confirmed filter", async () => {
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

    let resolveSearch!: () => void;
    let resolveFirstSave!: () => void;
    let rejectSecondSave!: (err: Error) => void;
    let saveCalls = 0;

    const wrappedApi = {
      ...ws,
      searchSlotListings: async (pid: string, key: string, force?: boolean) => {
        const snapshot = await ws.searchSlotListings(pid, key, force);
        return new Promise<Awaited<ReturnType<typeof ws.searchSlotListings>>>((resolve) => {
          resolveSearch = () => resolve(snapshot);
        });
      },
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        saveCalls += 1;
        if (saveCalls === 1) {
          const confirmed = await ws.saveSlotFilter(pid, filter);
          return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((resolve) => {
            resolveFirstSave = () => resolve(confirmed);
          });
        }
        return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((_resolve, reject) => {
          rejectSecondSave = reject;
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));

    // Start a search before editing filters so the search resolves with stale slotFilters.
    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    expect(await screen.findByRole("button", { name: "Searching…" })).toBeDisabled();
    await vi.waitFor(() => {
      expect(typeof resolveSearch).toBe("function");
    });

    // Edit 1 (Include In-Person -> true) and Edit 2 (Show first -> "es").
    fireEvent.click(screen.getByLabelText("Include In-Person listings"));
    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "es" } });

    // Wait until saveSlotFilter #1 has written Edit 1 and parked resolveFirstSave.
    await vi.waitFor(() => {
      expect(typeof resolveFirstSave).toBe("function");
    });

    // Failed profile creation must not wipe the active profile's optimistic filter state or search state.
    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));
    expect(await within(profileDialog).findByRole("alert")).toHaveTextContent(/name/i);
    await user.click(within(profileDialog).getByRole("button", { name: "Cancel" }));

    // Stale search resolves and must keep both optimistic filter edits.
    await act(async () => {
      resolveSearch();
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Include In-Person listings")).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("es");

    // Edit 1 confirms on the server, then Edit 2 fails: rollback must keep Edit 1 (Include In-Person = true)
    // and revert only Edit 2 (Show first = "price").
    await act(async () => {
      resolveFirstSave();
      await Promise.resolve();
    });
    await act(async () => {
      rejectSecondSave(new Error("Save failed"));
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Include In-Person listings")).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("price");
  });

  it("preserves watchEnabled across a pending reset with a stale search response and converges on a late-settling earlier save", async () => {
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
    const baseState = await ws.searchSlotListings(profileId, "gear:Ring 1", true);
    const baseRingFilter = baseState.slotFilters["gear:Ring 1"]!;
    await ws.saveSlotFilter(profileId, {
      ...baseRingFilter,
      showFirst: "es",
      watchEnabled: true
    });

    let resolveSearch!: () => void;
    let resolveReset!: () => void;
    let resolveEdit1!: () => void;
    let rejectEdit2!: (err: Error) => void;
    let saveCalls = 0;

    const wrappedApi = {
      ...ws,
      searchSlotListings: async (pid: string, key: string, force?: boolean) => {
        const snapshot = await ws.searchSlotListings(pid, key, force);
        return new Promise<Awaited<ReturnType<typeof ws.searchSlotListings>>>((resolve) => {
          resolveSearch = () => resolve(snapshot);
        });
      },
      resetSlotFilter: async (pid: string, key: string) => {
        const resetState = await ws.resetSlotFilter(pid, key);
        return new Promise<Awaited<ReturnType<typeof ws.resetSlotFilter>>>((resolve) => {
          resolveReset = () => resolve(resetState);
        });
      },
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        saveCalls += 1;
        if (saveCalls === 1) {
          const saved = await ws.saveSlotFilter(pid, filter);
          return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((resolve) => {
            resolveEdit1 = () => resolve(saved);
          });
        }
        return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((_resolve, reject) => {
          rejectEdit2 = reject;
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));
    expect(screen.getByLabelText(/Watch Ring 1/i)).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("es");

    await user.click(screen.getByRole("button", { name: "Search Trade2" }));
    await vi.waitFor(() => {
      expect(typeof resolveSearch).toBe("function");
    });

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await vi.waitFor(() => {
      expect(typeof resolveReset).toBe("function");
    });

    await act(async () => {
      resolveSearch();
      await Promise.resolve();
    });
    expect(screen.getByLabelText(/Watch Ring 1/i)).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("price");

    await act(async () => {
      resolveReset();
      await Promise.resolve();
    });
    expect(screen.getByLabelText(/Watch Ring 1/i)).toBeChecked();
    expect(screen.getByLabelText("Show first")).toHaveValue("price");

    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "es" } });
    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "life" } });
    await vi.waitFor(() => {
      expect(typeof resolveEdit1).toBe("function");
      expect(typeof rejectEdit2).toBe("function");
    });

    await act(async () => {
      rejectEdit2(new Error("Edit 2 failed"));
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Show first")).toHaveValue("price");

    await act(async () => {
      resolveEdit1();
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Show first")).toHaveValue("es");
  });

  it("updates upgradePlan prices when filter saves across different slots settle out of order", async () => {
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
    await ws.searchSlotListings(profileId, "gear:Body Armour", true);

    let resolveRing!: () => void;
    let resolveBody!: () => void;

    const wrappedApi = {
      ...ws,
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        const saved = await ws.saveSlotFilter(pid, filter);
        if (filter.upgradeKey === "gear:Ring 1") {
          return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((resolve) => {
            resolveRing = () => resolve(saved);
          });
        }
        return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((resolve) => {
          resolveBody = () => resolve(saved);
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));

    fireEvent.change(screen.getByLabelText("Max price in ex"), { target: { value: "25" } });
    await vi.waitFor(() => {
      expect(typeof resolveRing).toBe("function");
    });

    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Body Armour");
    fireEvent.click(screen.getByLabelText("Include In-Person listings"));
    await vi.waitFor(() => {
      expect(typeof resolveBody).toBe("function");
    });

    await act(async () => {
      resolveBody();
      await Promise.resolve();
    });
    await act(async () => {
      resolveRing();
      await Promise.resolve();
    });

    await user.click(screen.getByRole("button", { name: "Upgrade plan" }));
    const bodyRow = await screen.findByRole("button", { name: /Body Armour —/i });
    expect(within(bodyRow).getByText("185 ex")).toBeInTheDocument();
    const ringRow = screen.getByRole("button", { name: /Ring 1 —/i });
    expect(within(ringRow).queryByText("28 ex")).not.toBeInTheDocument();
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
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByLabelText("Max price in ex")).toHaveValue(25);
    expect(screen.queryAllByTestId("trade-offer-name")).toEqual([]);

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
    expect(screen.getByLabelText("Show first")).toHaveValue("es");
  });

  it("rolls back an in-flight filter save after a failed profile switch and reconciles deferred plan state when the last pending save rejects", async () => {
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

    let rejectPendingSave!: (err: Error) => void;
    let resolveRefresh!: () => void;
    let ringSaveConfirmed = false;
    let saveCall = 0;

    const wrappedApi = {
      ...ws,
      selectProfile: async () => {
        throw new Error("Switch failed");
      },
      refreshMarketData: async (pid: string, force?: boolean) => {
        const snapshot = await ws.refreshMarketData(pid, force);
        if (!force) return snapshot;
        return new Promise<Awaited<ReturnType<typeof ws.refreshMarketData>>>((resolve) => {
          resolveRefresh = () => resolve(snapshot);
        });
      },
      saveSlotFilter: async (pid: string, filter: Parameters<typeof ws.saveSlotFilter>[1]) => {
        saveCall += 1;
        if (saveCall === 1) {
          const result = await ws.saveSlotFilter(pid, filter);
          ringSaveConfirmed = true;
          return result;
        }
        return new Promise<Awaited<ReturnType<typeof ws.saveSlotFilter>>>((_resolve, reject) => {
          rejectPendingSave = reject;
        });
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    await user.click(await screen.findByRole("button", { name: "Trade" }));

    await user.click(screen.getByRole("button", { name: "Refresh economy and Trade2 data" }));
    await vi.waitFor(() => {
      expect(typeof resolveRefresh).toBe("function");
    });

    fireEvent.change(screen.getByLabelText("Show first"), { target: { value: "life" } });
    await vi.waitFor(() => {
      expect(ringSaveConfirmed).toBe(true);
    });

    await user.selectOptions(screen.getByLabelText("Slot"), "gear:Body Armour");
    fireEvent.click(screen.getByLabelText("Include In-Person listings"));
    await vi.waitFor(() => {
      expect(typeof rejectPendingSave).toBe("function");
    });

    await user.selectOptions(
      screen.getByLabelText("Active character profile and league"),
      "Alt Profile · Standard"
    );
    expect(await screen.findByText("Switch failed")).toBeInTheDocument();

    const getStateSpy = vi.spyOn(wrappedApi, "getWorkspaceState");
    await act(async () => {
      resolveRefresh();
      await Promise.resolve();
    });
    expect(getStateSpy).not.toHaveBeenCalled();

    await act(async () => {
      rejectPendingSave(new Error("Body save failed"));
      await Promise.resolve();
    });
    expect(await screen.findByText("Body save failed")).toBeInTheDocument();
    expect(screen.getByLabelText("Include In-Person listings")).not.toBeChecked();
    expect(getStateSpy).toHaveBeenCalledTimes(1);
  });
});
