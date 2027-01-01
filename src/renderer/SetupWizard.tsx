import type { Pob2Installation } from "../shared/setup-api";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { MAX_TITLE_LENGTH } from "../shared/constants";
import type { WorkspaceState } from "../shared/planner-api";
import {
  MAX_DISCORD_WEBHOOK_LENGTH,
  MAX_INSTALLATION_PATH_LENGTH,
  MAX_POE_SESSION_LENGTH,
  type CredentialSource,
  type SetupApi,
  type SetupCheckResult,
  type SetupState
} from "../shared/setup-api";
import { ModalDialog } from "./ModalDialog";

const STEPS = ["League & PoB2", "Live Alerts", "Discord & Done"] as const;

function CredentialField({
  label, source, active, secureStorage, input, limit, testLabel, onTest, remove, onRemove
}: {
  label: string;
  source: CredentialSource;
  active: boolean;
  secureStorage: boolean;
  input: RefObject<HTMLInputElement | null>;
  limit: number;
  testLabel: string;
  onTest: (draft?: string) => Promise<SetupCheckResult>;
  remove: boolean;
  onRemove: (remove: boolean) => void;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const checkSequence = useRef(0);
  const [result, setResult] = useState<SetupCheckResult | null>(null);
  const [testing, setTesting] = useState(false);
  const canEdit = secureStorage && source !== "developer" && !remove;

  useEffect(() => {
    if (!active) {
      checkSequence.current += 1;
      setVisible(false);
      setHasDraft(Boolean(input.current?.value.trim()));
      setResult(null);
    }
  }, [active, input]);

  async function test() {
    const sequence = ++checkSequence.current;
    setTesting(true);
    setResult(null);
    const result = await onTest(input.current?.value.trim() || undefined).catch(() => ({
      status: "unavailable" as const,
      message: "Could not run the connection check. Try again."
    }));
    if (sequence === checkSequence.current) setResult(result);
    setTesting(false);
  }

  return (
    <fieldset className="setup-fields" disabled={testing}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <div className="setup-input-row">
          <input
            ref={input}
            className="input"
            id={id}
            type={visible && active ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            maxLength={limit}
            disabled={!canEdit}
            placeholder={source === "stored" ? "Enter a replacement" : undefined}
            onChange={(event) => {
              setHasDraft(Boolean(event.currentTarget.value.trim()));
              setResult(null);
            }}
          />
          <button type="button" className="quiet" disabled={!canEdit}
            aria-label={`${visible ? "Hide" : "Show"} ${label}`}
            onClick={() => setVisible(!visible)}>
            {visible ? "Hide" : "Show"}
          </button>
        </div>
        {source === "developer" ? <p className="muted">Configured by .env.local</p> : null}
        {source === "stored" ? <p className="muted">Saved in OS credential storage.</p> : null}
      </div>
      {source === "stored" ? (
        <label className="setup-remove">
          <input
            type="checkbox"
            checked={remove}
            onChange={(event) => {
              onRemove(event.currentTarget.checked);
              setResult(null);
            }}
          />
          Remove saved credential
        </label>
      ) : null}
      <button type="button" className="quiet"
        disabled={remove || (!secureStorage && source !== "developer") || (source === "missing" && !hasDraft)}
        onClick={() => void test()}>
        {testing ? "Checking…" : testLabel}
      </button>
      {result && active ? <p className="setup-result" role={result.status === "ok" ? "status" : "alert"}>{result.message}</p> : null}
    </fieldset>
  );
}

interface SetupWizardProps {
  api: SetupApi;
  onChoosePob2Installation?: () => Promise<Pob2Installation | null>;
  initial: SetupState;
  profileId: string;
  initialLeague: string;
  onClose: () => void;
  onSaved: (state: WorkspaceState, installation: Pob2Installation) => void;
}

export function SetupWizard({ api, onChoosePob2Installation, initial, profileId, initialLeague, onClose, onSaved }: SetupWizardProps) {
  const titleId = useId();
  const leagueId = useId();
  const [step, setStep] = useState(0);
  const [league, setLeague] = useState(initialLeague);
  const [pob2Directory, setPob2Directory] = useState(initial.pob2Directory);
  const [luaJitPath, setLuaJitPath] = useState(initial.luaJitPath);
  const [verification, setVerification] = useState<SetupCheckResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tradeBrowserSession, setTradeBrowserSession] = useState(Boolean(initial.tradeBrowserSession));
  const [browserSessionBusy, setBrowserSessionBusy] = useState(false);
  const [browserSessionResult, setBrowserSessionResult] = useState<SetupCheckResult | null>(null);
  const poeSession = useRef<HTMLInputElement>(null);
  const discordWebhook = useRef<HTMLInputElement>(null);
  const [removePoe, setRemovePoe] = useState(false);
  const [removeDiscord, setRemoveDiscord] = useState(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const leagueOptions = [...new Set(initial.leagues)];
  const canAdvance = Boolean(league.trim());

  useEffect(() => {
    stepHeading.current?.focus();
  }, [step]);

  async function chooseInstallation() {
    if (!onChoosePob2Installation) return;
    setVerifying(true);
    try {
      const selected = await onChoosePob2Installation();
      if (selected) {
        setPob2Directory(selected.pob2Directory);
        setLuaJitPath(selected.luaJitPath);
        setVerification({ status: "ok", message: "PoB2 and LuaJIT selected. Finish Setup to use them for verification." });
      }
    } catch {
      setVerification({ status: "invalid", message: "Choose a PoB2 source folder with HeadlessWrapper.lua and an executable LuaJIT file." });
    } finally {
      setVerifying(false);
    }
  }

  async function verify() {
    setVerifying(true);
    setVerification(null);
    try {
      setVerification(await api.verifyPob2Installation({ pob2Directory, luaJitPath }));
    } catch {
      setVerification({ status: "unavailable", message: "Could not verify these paths. Try again." });
    } finally {
      setVerifying(false);
    }
  }

  async function save(skipDiscord: boolean) {
    setSaving(true);
    setSaveError(null);
    const poe = removePoe ? null : poeSession.current?.value.trim() || undefined;
    const discord = removeDiscord ? null : skipDiscord ? undefined : discordWebhook.current?.value.trim() || undefined;
    try {
      const state = await api.saveSetup({
        profileId, league, pob2Directory, luaJitPath,
        ...(poe !== undefined ? { poeSession: poe } : {}),
        ...(discord !== undefined ? { discordWebhook: discord } : {})
      });
      stepHeading.current?.closest("dialog")?.close();
      onSaved(state, { pob2Directory, luaJitPath });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : "Could not save setup.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalDialog
      open
      titleId={titleId}
      title="Setup Wizard"
      lockClose={saving}
      onClose={onClose}
      footer={<>
        {step > 0 ? <button type="button" className="quiet" disabled={saving} onClick={() => setStep(step - 1)}>Back</button> : null}
        {step === 1 ? (
          <button type="button" className="quiet" onClick={() => {
            if (poeSession.current) poeSession.current.value = "";
            setStep(2);
          }}>Skip for now</button>
        ) : null}
        {step === 2 ? <button type="button" className="quiet" disabled={saving || !canAdvance} onClick={() => void save(true)}>Skip Discord</button> : null}
        {step < 2 ? (
          <button type="button" className="action" disabled={!canAdvance} onClick={() => setStep(step + 1)}>Next</button>
        ) : (
          <button type="button" className="action" disabled={saving || !canAdvance} onClick={() => void save(false)}>{saving ? "Saving…" : "Done"}</button>
        )}
      </>}
    >
      <ol className="setup-steps" aria-label="Setup steps">
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined}>{label}</li>
        ))}
      </ol>
      <h3 className="setup-heading" ref={stepHeading} tabIndex={-1}>{STEPS[step]}</h3>
      {saveError && <p className="error-banner" role="alert">{saveError}</p>}
      <fieldset className="setup-fields" disabled={saving}>
        <section hidden={step !== 0}>
          <div className="field">
            <label htmlFor={leagueId}>Active PoE 2 Trade league</label>
            <div className="setup-input-row">
              <input
                className="input"
                id={leagueId}
                value={league}
                maxLength={MAX_TITLE_LENGTH}
                onChange={(event) => setLeague(event.currentTarget.value)}
              />
              {leagueOptions.length > 0 ? (
                <select
                  className="input"
                  aria-label="Current leagues"
                  value={leagueOptions.includes(league) ? league : ""}
                  onChange={(event) => setLeague(event.currentTarget.value)}
                >
                  <option value="" disabled>Current leagues</option>
                  {leagueOptions.map((name) => (
                    <option value={name} key={name}>{name}</option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>
          <p>Import your character in PoB2 using its Path of Exile sign-in, then export a Snapshot. Planning and on-demand Trade2 searches need no credentials in this app.</p>
          <details className="setup-guide">
            <summary>Local PoB2 and LuaJIT (optional)</summary>
            <p className="field-hint">Use a PoB2 source checkout and a LuaJIT runtime compatible with that release.</p>
            {onChoosePob2Installation ? (
              <button type="button" className="quiet" disabled={verifying} onClick={() => void chooseInstallation()}>
                Choose PoB2 and LuaJIT
              </button>
            ) : null}
            {onChoosePob2Installation && (pob2Directory || luaJitPath) ? (
              <button type="button" className="text" disabled={verifying} onClick={() => {
                setPob2Directory("");
                setLuaJitPath("");
                setVerification(null);
              }}>Clear paths</button>
            ) : null}
            <div className="field">
              <label htmlFor={`${titleId}-pob`}>PoB2 folder</label>
              <input className="input" id={`${titleId}-pob`} value={pob2Directory} maxLength={MAX_INSTALLATION_PATH_LENGTH} disabled={verifying} readOnly={Boolean(onChoosePob2Installation)}
                onChange={(event) => { setPob2Directory(event.currentTarget.value); setVerification(null); }} />
            </div>
            <div className="field">
              <label htmlFor={`${titleId}-lua`}>LuaJIT executable path</label>
              <input className="input" id={`${titleId}-lua`} value={luaJitPath} maxLength={MAX_INSTALLATION_PATH_LENGTH} disabled={verifying} readOnly={Boolean(onChoosePob2Installation)}
                onChange={(event) => { setLuaJitPath(event.currentTarget.value); setVerification(null); }} />
            </div>
            <button type="button" className="quiet" disabled={verifying || !pob2Directory.trim() || !luaJitPath.trim()}
              onClick={() => void verify()}>{verifying ? "Checking…" : "Verify paths"}</button>
            {verification ? <p className="setup-result" role={verification.status === "ok" ? "status" : "alert"}>{verification.message}</p> : null}
          </details>
        </section>
        <section hidden={step !== 1}>
          {api.openTradeSession ? (
            <div className="setup-fields">
              <p><strong>Trade2 browser session (recommended)</strong> — sign in and complete Cloudflare verification directly in a built-in browser window so Live Search can connect without copying cookies.</p>
              <div className="setup-input-row">
                <button
                  type="button"
                  className="action"
                  disabled={browserSessionBusy}
                  onClick={() => {
                    setBrowserSessionBusy(true);
                    setBrowserSessionResult(null);
                    void api.openTradeSession!()
                      .then(async (result) => {
                        setBrowserSessionResult(result);
                        try {
                          const next = await api.getSetupState(false);
                          setTradeBrowserSession(Boolean(next.tradeBrowserSession));
                        } catch {
                          if (result.status === "ok") setTradeBrowserSession(true);
                          else if (result.status === "invalid") setTradeBrowserSession(false);
                        }
                      })
                      .catch(() => {
                        setBrowserSessionResult({ status: "unavailable", message: "Could not open the Trade2 browser window. Try again." });
                      })
                      .finally(() => setBrowserSessionBusy(false));
                  }}
                >
                  {browserSessionBusy ? "Waiting for Trade2 window…" : tradeBrowserSession ? "Verify Trade2 Session" : "Sign in & Verify Trade2"}
                </button>
                {tradeBrowserSession && api.clearTradeSession ? (
                  <button
                    type="button"
                    className="quiet"
                    disabled={browserSessionBusy}
                    onClick={() => {
                      setBrowserSessionBusy(true);
                      setBrowserSessionResult(null);
                      void api.clearTradeSession!()
                        .then((next) => {
                          setTradeBrowserSession(Boolean(next.tradeBrowserSession));
                          setBrowserSessionResult({ status: "ok", message: "Signed out of the Trade2 browser session." });
                        })
                        .catch(() => {
                          setBrowserSessionResult({ status: "unavailable", message: "Could not clear the Trade2 browser session." });
                        })
                        .finally(() => setBrowserSessionBusy(false));
                    }}
                  >
                    Sign out
                  </button>
                ) : null}
              </div>
              {tradeBrowserSession ? <p className="muted">Browser session active.</p> : null}
              {browserSessionResult ? (
                <p className="setup-result" role={browserSessionResult.status === "ok" ? "status" : "alert"}>
                  {browserSessionResult.message}
                </p>
              ) : null}
            </div>
          ) : null}
          <p>Optional. POESESSID is only needed for Live Search alerts. It grants access to your account, so keep it private. To rotate it, sign out on Path of Exile, sign back in, and copy the new value.</p>
          <details className="setup-guide">
            <summary>Find POESESSID in your browser</summary>
            <ol>
              <li>Sign in at <a href="https://www.pathofexile.com/" target="_blank" rel="noreferrer">pathofexile.com</a> and open Developer Tools.</li>
              <li>Open the Application tab in Chrome or Edge, or Storage in Firefox.</li>
              <li>Expand Cookies, choose pathofexile.com, and copy the <strong>Value</strong> for <code>POESESSID</code>.</li>
            </ol>
            <figure className="setup-illustration">
              <figcaption>DevTools · Application</figcaption>
              <div className="setup-diagram">
                <div>Cookies<br /><strong>www.pathofexile.com</strong></div>
                <div><strong>Name</strong><br /><code>POESESSID</code></div>
                <div><strong>Value</strong><br />••••••••</div>
              </div>
            </figure>
          </details>
          {!initial.secureStorage && initial.credentials.poeSession !== "developer" ? (
            <p className="notice">OS credential storage is unavailable. You can skip this step and return to Setup later.</p>
          ) : null}
          <CredentialField label="POESESSID" source={initial.credentials.poeSession} active={step === 1}
            secureStorage={initial.secureStorage} input={poeSession} limit={MAX_POE_SESSION_LENGTH} testLabel="Test Connection" onTest={api.testTradeConnection}
            remove={removePoe} onRemove={setRemovePoe} />
        </section>
        <section hidden={step !== 2}>
          <p>Optional. A Discord webhook posts alerts to a channel you choose. Keep its URL private.</p>
          <details className="setup-guide">
            <summary>Create a Discord webhook</summary>
            <ol>
              <li>Open the channel's settings and select Integrations, then Webhooks.</li>
              <li>Choose New Webhook and confirm the destination channel.</li>
              <li>Use <strong>Copy Webhook URL</strong> and paste it below. Send Test posts a visible message in that channel.</li>
            </ol>
            <figure className="setup-illustration">
              <figcaption>Discord · Channel Settings</figcaption>
              <div className="setup-diagram"><div>Integrations</div><div>Webhooks</div><div><strong>Copy Webhook URL</strong></div></div>
            </figure>
          </details>
          {!initial.secureStorage && initial.credentials.discordWebhook !== "developer" ? (
            <p className="notice">OS credential storage is unavailable. You can skip Discord and return to Setup later.</p>
          ) : null}
          <CredentialField label="Discord webhook URL" source={initial.credentials.discordWebhook} active={step === 2}
            secureStorage={initial.secureStorage} input={discordWebhook} limit={MAX_DISCORD_WEBHOOK_LENGTH} testLabel="Send Test" onTest={api.sendDiscordTest}
            remove={removeDiscord} onRemove={setRemoveDiscord} />
        </section>
      </fieldset>
    </ModalDialog>
  );
}
