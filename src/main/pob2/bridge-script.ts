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

local allocMode = node and build.spec.allocNodes[node].allocMode
local weaponSet = slot.weaponSet or (allocMode ~= 0 and allocMode or nil)
local mainGroup = weaponSet and build.skillsTab.socketGroupList[build.mainSocketGroup]
if mainGroup and mainGroup["set" .. weaponSet] == false then
  for index = 1, count do print(prefix .. " " .. index .. " skip") end
  print(prefix .. " done")
  return
end
if weaponSet then build.itemsTab.activeItemSet.weaponSet = weaponSet end

local calculate, baseline = build.calcsTab:GetMiscCalculator()
assert(type(calculate) == "function" and type(baseline) == "table")
if weaponSet then baseline = calculate({ weaponSet = weaponSet }, true) end
local stats = { "TotalEHP", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Spirit" }

local function damage(output)
  if baseline.FullDPS then return output.FullDPS end
  local player = output.CombinedDPS or output.TotalDPS
  local minion = output.Minion and (output.Minion.CombinedDPS or output.Minion.TotalDPS)
  if player or minion then return (player or 0) + (minion or 0) end
end

local function finite(value)
  return type(value) == "number" and value == value and math.abs(value) ~= math.huge
end
local function measure(output)
  local values = { damage(output) }
  for i, stat in ipairs(stats) do values[i + 1] = output[stat] end
  for i = 1, #stats + 1 do assert(finite(values[i])) end
  return values
end
local starting = measure(baseline)

for index, raw in ipairs(candidates) do
  local ok, result = pcall(function()
    local item = new("Item"):Item(raw)
    assert(item.base and build.itemsTab:IsItemValidForSlot(item, slotName))
    local result = {}
    for i, value in ipairs(measure(calculate({ repSlotName = slotName, repItem = item, weaponSet = weaponSet }, true))) do
      result[i] = string.format("%.17g", value - starting[i])
    end
    return table.concat(result, " ")
  end)
  print(prefix .. " " .. index .. " " .. (ok and result or "skip"))
end
print(prefix .. " done")
`;
