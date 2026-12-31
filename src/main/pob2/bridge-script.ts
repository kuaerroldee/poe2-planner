// A binary scratch file carries byte-framed data. Candidate text is parsed by PoB2, never evaluated as Lua.
export const POB2_BRIDGE_SCRIPT = String.raw`
local prefix = "POE2PLANNER/1"
local input = assert(io.open(arg[1], "rb"))
assert(input:read("*l") == prefix)
local function text(max)
  local size = tonumber(input:read("*l"))
  assert(size and size >= 0 and size <= max and size % 1 == 0)
  local value = size == 0 and "" or input:read(size)
  assert(value and #value == size)
  return value
end

local snapshot = text(10485760)
local key = text(1024)
local count = tonumber(input:read("*l"))
assert(count and count >= 1 and count <= 12 and count % 1 == 0)
local candidates = {}
for i = 1, count do candidates[i] = text(32768) end
input:close()

-- The upstream wrapper loads its device stubs before Launch.lua. Keep this
-- process's PoB2 settings separate from the installed checkout and desktop app.
local scratch = arg[2]
local originalDofile = dofile
dofile = function(file)
  if file == "_SimpleGraphic.def.lua" then
    originalDofile(file)
    GetScriptPath = function() return scratch end
    GetRuntimePath = function() return scratch end
    GetUserPath = function() return scratch end
    return
  end
  return originalDofile(file)
end
dofile("HeadlessWrapper.lua")
dofile = originalDofile
assert(loadBuildFromXML)
loadBuildFromXML(snapshot, "POE2Planner verification")
assert(build and build.itemsTab and build.calcsTab and build.targetVersion)
local activeMain = __mainObject__ and __mainObject__.main
assert(activeMain and activeMain.mode == "BUILD" and activeMain.modes.BUILD == build)
assert(not __mainObject__.promptMsg and not (activeMain.popups and activeMain.popups[1]))

local slotName = key:match("^gear:(.+)$") or key:match("^flask%-charm:(.+)$")
local node = tonumber(key:match("^jewel:(%d+)$"))
if node then
  local socket = build.itemsTab.sockets[node]
  assert(socket and build.spec.allocNodes[node])
  slotName = socket.slotName
end
local slot = slotName and build.itemsTab.slots[slotName]
assert(slot and not slot.inactive)

local calculate, baseline = build.calcsTab:GetMiscCalculator()
assert(type(calculate) == "function" and type(baseline) == "table")
local damageKey = baseline.FullDPS and "FullDPS" or (baseline.CombinedDPS and "CombinedDPS" or "TotalDPS")
local stats = { damageKey, "TotalEHP", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Spirit" }

local function finite(value)
  return type(value) == "number" and value == value and math.abs(value) ~= math.huge
end
local starting = {}
for i, stat in ipairs(stats) do
  assert(finite(baseline[stat]))
  starting[i] = baseline[stat]
end

for index, raw in ipairs(candidates) do
  local ok, result = pcall(function()
    local item = new("Item"):Item(raw)
    assert(item.base and build.itemsTab:IsItemValidForSlot(item, slotName))
    local output = calculate({ repSlotName = slotName, repItem = item }, true)
    local result = {}
    for i, stat in ipairs(stats) do
      assert(finite(output[stat]))
      result[i] = string.format("%.17g", output[stat] - starting[i])
    end
    return table.concat(result, " ")
  end)
  print(prefix .. " " .. index .. " " .. (ok and result or "skip"))
end
print(prefix .. " done")
`;
