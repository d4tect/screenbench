local host = {
    read = js_read,
    readJson = js_readJson,
    write = js_write,
    remove = js_remove,
    list = js_list,
    create = js_create,
    call = js_call,
    log = js_log,
    state = js_state,
    sound = js_sound,
    reply = js_reply
}

local bench = {}
local vehicleDir = ""
local time = 0
local frame = 0
local inputs = {}
local mouse = {x = 0, z = 0, clicked = false, wheel = 0}
local zones = {}
local zoneOwner = ""

nop = function() end
unpack = unpack or table.unpack
math.pow = math.pow or function(a, b) return a ^ b end
math.randomseed(7)

local function say(level, ...)
    local out = {}
    for i = 1, select("#", ...) do
        out[i] = tostring((select(i, ...)))
    end
    host.log(level, table.concat(out, " "))
end

function print(...) say("print", ...) end
function log(level, origin, msg)
    say(level == "E" and "error" or level == "W" and "warn" or "print", tostring(origin) .. ": " .. tostring(msg))
end
function dump(...)
    local out = {}
    for i = 1, select("#", ...) do out[i] = serialize((select(i, ...))) end
    say("print", unpack(out))
end
dumpz = dump

local stubMeta = {}
local stub = setmetatable({}, stubMeta)
local zero = function() return 0 end
stubMeta.__index = function() return stub end
stubMeta.__newindex = nop
stubMeta.__call = function() return stub end
stubMeta.__add = zero
stubMeta.__sub = zero
stubMeta.__mul = zero
stubMeta.__div = zero
stubMeta.__mod = zero
stubMeta.__pow = zero
stubMeta.__unm = zero
stubMeta.__concat = function(a, b)
    return (a == stub and "" or tostring(a)) .. (b == stub and "" or tostring(b))
end
stubMeta.__tostring = function() return "stub" end

local function withStub(t)
    return setmetatable(t, {__index = function() return stub end})
end

local escapes = {['"'] = '\\"', ["\\"] = "\\\\", ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t"}
local function quote(s)
    return '"' .. s:gsub('[%c"\\]', function(c)
        return escapes[c] or string.format("\\u%04x", c:byte())
    end) .. '"'
end

local function encode(v, depth)
    local t = type(v)
    if t == "number" then
        if v ~= v then return "null" end
        if v == math.huge then return "1e308" end
        if v == -math.huge then return "-1e308" end
        return string.format("%.14g", v)
    elseif t == "string" then
        return quote(v)
    elseif t == "boolean" then
        return tostring(v)
    elseif t == "table" then
        if v == stub or depth > 24 then return "null" end
        local n = #v
        local count = 0
        for _ in pairs(v) do count = count + 1 end
        local out = {}
        if n > 0 and n == count then
            for i = 1, n do out[i] = encode(v[i], depth + 1) end
            return "[" .. table.concat(out, ",") .. "]"
        end
        for k, x in pairs(v) do
            local tx = type(x)
            if tx ~= "function" and tx ~= "userdata" and tx ~= "thread" then
                out[#out + 1] = quote(tostring(k)) .. ":" .. encode(x, depth + 1)
            end
        end
        return "{" .. table.concat(out, ",") .. "}"
    end
    return "null"
end

function jsonEncode(v) return encode(v, 0) end
jsonEncodePretty = jsonEncode

local function utf8char(c)
    if c < 128 then return string.char(c) end
    if c < 2048 then return string.char(192 + math.floor(c / 64), 128 + c % 64) end
    return string.char(224 + math.floor(c / 4096), 128 + math.floor(c / 64) % 64, 128 + c % 64)
end
local unescapes = {b = "\b", f = "\f", n = "\n", r = "\r", t = "\t"}

local decodeValue
local function decodeString(s, i)
    local j = i + 1
    while true do
        local k = s:find('["\\]', j)
        if not k then error("bad json string") end
        if s:sub(k, k) == '"' then
            local raw = s:sub(i + 1, k - 1)
            if raw:find("\\", 1, true) then
                raw = raw:gsub("\\u(%x%x%x%x)", function(h) return utf8char(tonumber(h, 16)) end)
                raw = raw:gsub("\\(.)", function(c) return unescapes[c] or c end)
            end
            return raw, k + 1
        end
        j = k + 2
    end
end
decodeValue = function(s, i)
    i = s:find("%S", i)
    local c = s:sub(i, i)
    if c == "{" then
        local t = {}
        i = s:find("%S", i + 1)
        if s:sub(i, i) == "}" then return t, i + 1 end
        while true do
            local k
            k, i = decodeString(s, i)
            i = s:find(":", i, true) + 1
            t[tonumber(k) or k], i = decodeValue(s, i)
            i = s:find("%S", i)
            if s:sub(i, i) == "}" then return t, i + 1 end
            i = s:find('"', i, true)
        end
    elseif c == "[" then
        local t, n = {}, 0
        i = s:find("%S", i + 1)
        if s:sub(i, i) == "]" then return t, i + 1 end
        while true do
            n = n + 1
            t[n], i = decodeValue(s, i)
            i = s:find("%S", i)
            if s:sub(i, i) == "]" then return t, i + 1 end
            i = i + 1
        end
    elseif c == '"' then
        return decodeString(s, i)
    elseif c == "t" then
        return true, i + 4
    elseif c == "f" then
        return false, i + 5
    elseif c == "n" then
        return nil, i + 4
    end
    local a, b = s:find("^-?[%d%.eE%+%-]+", i)
    return tonumber(s:sub(a, b)), b + 1
end

function jsonDecode(s)
    if type(s) ~= "string" or s == "" then return nil end
    local ok, v = pcall(decodeValue, s, 1)
    return ok and v or nil
end

function deepcopy(t)
    if type(t) ~= "table" then return t end
    local out = {}
    for k, v in pairs(t) do out[k] = deepcopy(v) end
    return setmetatable(out, getmetatable(t))
end
function shallowcopy(t)
    local out = {}
    for k, v in pairs(t) do out[k] = v end
    return out
end
function tableMerge(a, b)
    for k, v in pairs(b) do a[k] = v end
    return a
end
function tableMergeRecursive(a, b)
    for k, v in pairs(b) do
        if type(v) == "table" and type(a[k]) == "table" then tableMergeRecursive(a[k], v) else a[k] = v end
    end
    return a
end
function tableSize(t)
    local n = 0
    for _ in pairs(t or {}) do n = n + 1 end
    return n
end
function tableIsEmpty(t) return t == nil or next(t) == nil end
function tableContains(t, x)
    for _, v in pairs(t) do if v == x then return true end end
    return false
end
function tableKeys(t)
    local out = {}
    for k in pairs(t) do out[#out + 1] = k end
    return out
end
function arrayConcat(a, b)
    for _, v in ipairs(b) do a[#a + 1] = v end
    return a
end
function tableFromHeaderTable(rows)
    local out, head, extra = {}, nil, {}
    for _, row in ipairs(rows or {}) do
        if type(row) == "table" and #row == 0 then
            tableMerge(extra, row)
        elseif not head then
            head = row
        else
            local item = shallowcopy(extra)
            for i, name in ipairs(head) do item[name] = row[i] end
            if type(row[#head + 1]) == "table" then tableMerge(item, row[#head + 1]) end
            out[#out + 1] = item
        end
    end
    return out
end

function serialize(v, depth)
    depth = depth or 0
    if type(v) == "string" then return string.format("%q", v) end
    if type(v) ~= "table" then return tostring(v) end
    if depth > 12 then return "{}" end
    local out = {}
    for k, x in pairs(v) do
        local key = type(k) == "number" and "[" .. k .. "]" or string.format("[%q]", tostring(k))
        out[#out + 1] = key .. "=" .. serialize(x, depth + 1)
    end
    return "{" .. table.concat(out, ",") .. "}"
end

function clamp(x, a, b) return math.min(math.max(x, a), b) end
function sign(x) return x > 0 and 1 or x < 0 and -1 or 0 end
sign2 = function(x) return x >= 0 and 1 or -1 end
fsign = sign
function round(x) return math.floor(x + 0.5) end
function lerp(a, b, t) return a + (b - a) * t end
function linearScale(v, a, b, c, d) return c + (d - c) * clamp((v - a) / (b - a), 0, 1) end
function smoothstep(x) x = clamp(x, 0, 1) return x * x * (3 - 2 * x) end
function isnan(x) return x ~= x end
function isinf(x) return x == math.huge or x == -math.huge end
function string.startswith(s, p) return s:sub(1, #p) == p end
function string.endswith(s, p) return p == "" or s:sub(-#p) == p end
function string.split(s, d)
    local out = {}
    for x in s:gmatch("([^" .. (d or "%s") .. "]+)") do out[#out + 1] = x end
    return out
end
split = string.split
function string.trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
trim = string.trim

local vecMeta = {}
vecMeta.__index = vecMeta
local function num(x) return type(x) == "number" and x or 0 end
function vec3(x, y, z)
    if type(x) == "table" then
        return setmetatable({x = num(x.x or x[1]), y = num(x.y or x[2]), z = num(x.z or x[3])}, vecMeta)
    end
    return setmetatable({x = num(x), y = num(y), z = num(z)}, vecMeta)
end
Point3F = vec3
float3 = vec3
vecMeta.__add = function(a, b) return vec3(a.x + b.x, a.y + b.y, a.z + b.z) end
vecMeta.__sub = function(a, b) return vec3(a.x - b.x, a.y - b.y, a.z - b.z) end
vecMeta.__unm = function(a) return vec3(-a.x, -a.y, -a.z) end
vecMeta.__mul = function(a, b)
    if type(a) == "number" then return vec3(a * b.x, a * b.y, a * b.z) end
    if type(b) == "number" then return vec3(a.x * b, a.y * b, a.z * b) end
    return vec3(a.x * num(b.x), a.y * num(b.y), a.z * num(b.z))
end
vecMeta.__div = function(a, b) return vec3(a.x / b, a.y / b, a.z / b) end
vecMeta.__eq = function(a, b) return a.x == b.x and a.y == b.y and a.z == b.z end
vecMeta.__tostring = function(a) return "vec3(" .. a.x .. "," .. a.y .. "," .. a.z .. ")" end
function vecMeta:dot(b) return self.x * b.x + self.y * b.y + self.z * b.z end
function vecMeta:cross(b)
    return vec3(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x)
end
function vecMeta:length() return math.sqrt(self:dot(self)) end
function vecMeta:squaredLength() return self:dot(self) end
function vecMeta:normalized()
    local l = self:length()
    return l > 0 and self / l or vec3()
end
function vecMeta:normalize()
    local n = self:normalized()
    self.x, self.y, self.z = n.x, n.y, n.z
end
function vecMeta:distance(b) return (self - b):length() end
function vecMeta:squaredDistance(b) return (self - b):squaredLength() end
function vecMeta:set(x, y, z)
    if type(x) == "table" then x, y, z = x.x, x.y, x.z end
    self.x, self.y, self.z = x, y, z
end
function vecMeta:setCross(a, b) self:set(a:cross(b)) end
function vecMeta:setAdd(b) self:set(self + b) end
function vecMeta:setSub(b) self:set(self - b) end
function vecMeta:setScaled(k) self:set(self * k) end
function vecMeta:setSub2(a, b) self:set(a - b) end
function vecMeta:setAdd2(a, b) self:set(a + b) end
function vecMeta:setLerp(a, b, t) self:set(a + (b - a) * t) end
function vecMeta:xnormOnLine(a, b)
    local d = b - a
    return (self - a):dot(d) / math.max(d:squaredLength(), 1e-30)
end
function vecMeta:distanceToLine(a, b) return self:distance(a + (b - a) * self:xnormOnLine(a, b)) end
function vecMeta:distanceToLineSegment(a, b) return self:distance(a + (b - a) * clamp(self:xnormOnLine(a, b), 0, 1)) end
function vecMeta:z0() return vec3(self.x, self.y, 0) end
function vecMeta:projectToOriginPlane(n) return self - n * self:dot(n) end
function vecMeta:toTable() return {self.x, self.y, self.z} end
function vecMeta:copy() return vec3(self) end
function vecMeta:xyz() return self.x, self.y, self.z end

local quatMeta = {__mul = function(a, b) return b end}
quatMeta.__index = quatMeta
function quatMeta:normalized() return self end
function quatMeta:inversed() return self end
function quatMeta:toEulerYXZ() return vec3() end
function quat(x, y, z, w)
    if type(x) == "table" then return setmetatable({x = 0, y = 0, z = 0, w = 1}, quatMeta) end
    return setmetatable({x = x or 0, y = y or 0, z = z or 0, w = w or 1}, quatMeta)
end
QuatF = quat
quatFromDir = function() return quat() end
quatFromEuler = quatFromDir
quatFromAxisAngle = quatFromDir
function Point2I(x, y) return {x = x, y = y} end
Point2F = Point2I
function ColorF(r, g, b, a) return {r = r, g = g, b = b, a = a} end
ColorI = ColorF
color = function() return 0 end

local smoothMeta = {}
smoothMeta.__index = smoothMeta
function smoothMeta:get(x, dt)
    local k = dt and math.min(dt * self.rate, 1) or self.k
    self.state = self.state + (x - self.state) * k
    return self.state
end
smoothMeta.getUncapped = smoothMeta.get
smoothMeta.getWithRate = function(self, x, dt) return self:get(x, dt) end
function smoothMeta:set(x) self.state = x end
function smoothMeta:value() return self.state end
function smoothMeta:reset() self.state = self.start end
local function smoother(rate, k, start)
    return setmetatable({rate = num(rate), k = k, state = num(start), start = num(start)}, smoothMeta)
end
function newExponentialSmoothing(window, start) return smoother(10, 2 / (num(window) + 1), start) end
function newTemporalSmoothing(a, b, _, start) return smoother(a or 1, 1, start) end
function newTemporalSmoothingNonLinear(a, b, start) return smoother(a or 1, 1, start) end
newTemporalSigmoidSmoothing = newTemporalSmoothing
newTemporalSpring = newTemporalSmoothing
function hptimer()
    return {stop = function() return 0 end, reset = nop, stopAndReset = function() return 0 end}
end
HighPerfTimer = hptimer

local jsonCache = {}
local listCache = {}
local function clean(p) return (tostring(p):gsub("\\", "/"):gsub("^/+", ""):gsub("//+", "/")) end
function readFile(p) return host.read(clean(p)) end
function writeFile(p, s)
    p = clean(p)
    jsonCache[p] = nil
    listCache = {}
    host.write(p, s)
    return true
end
function jsonReadFile(p)
    p = clean(p)
    local hit = jsonCache[p]
    if hit == nil then
        local s = host.readJson(p)
        hit = s and jsonDecode(s) or false
        jsonCache[p] = hit
    end
    return hit and deepcopy(hit) or nil
end
function jsonWriteFile(p, t) return writeFile(p, jsonEncode(t)) end

FS = withStub({})
function FS:fileExists(p) return host.read(clean(p)) ~= nil end
function FS:directoryExists(p) return #FS:findFiles(p, "*", -1) > 0 end
function FS:findFiles(dir, pattern, depth)
    local key = clean(dir) .. "|" .. tostring(pattern) .. "|" .. tostring(depth)
    if not listCache[key] then
        listCache[key] = jsonDecode(host.list(clean(dir), pattern or "*", depth or 0)) or {}
    end
    return shallowcopy(listCache[key])
end
function FS:removeFile(p)
    p = clean(p)
    jsonCache[p] = nil
    listCache = {}
    host.remove(p)
end
FS.remove = FS.removeFile
function FS:directoryCreate() return true end
function FS:directoryRemove() return true end

local function makeEnv(name)
    local env = setmetatable({}, {__index = _G})
    env._G = env
    env.__envName = name
    return env
end
local VE = makeEnv("vehicle")
local GE = makeEnv("game")

local seenErrors = {}
local function complain(where, err)
    err = tostring(err):gsub('%[string "([^"]*)"%]', "%1")
    local key = where .. err
    seenErrors[key] = (seenErrors[key] or 0) + 1
    if seenErrors[key] == 1 then say("error", where .. ": " .. err) end
end

local function guard(where, f, ...)
    local ok, a, b = pcall(f, ...)
    if not ok then complain(where, a) end
    return ok, a, b
end

local chunkCache, chunkCount = {}, 0
local function compile(env, code, name)
    local key = env.__envName .. code
    local f = chunkCache[key]
    if f then return f end
    local err
    f, err = loadstring(code, "=" .. name)
    if not f then return nil, err end
    setfenv(f, env)
    chunkCount = chunkCount + 1
    if chunkCount > 600 then chunkCache, chunkCount = {}, 0 end
    chunkCache[key] = f
    return f
end

local function runString(env, code, where)
    local f, err = compile(env, code, where)
    if not f then return complain(where, err) end
    local ok, a = guard(where, f)
    return ok and a or nil
end

local function loadModule(env, path)
    local code = readFile(path)
    if not code then return nil end
    local f, err = loadstring(code, "=" .. path:match("[^/]+$"))
    if not f then
        complain(path, err)
        return nil
    end
    setfenv(f, env)
    local ok, m = guard(path, f)
    return ok and m or nil
end

local loadedLibs = {[VE] = {}, [GE] = {}}
local builtins = {
    ["socket.http"] = {request = function(r)
        say("warn", "the mod tried to open a web address, which the bench blocks: " .. tostring(type(r) == "table" and r.url or r))
        return nil
    end},
    ["ltn12"] = withStub({}),
    ["ffi"] = withStub({})
}
local function makeRequire(env, roots)
    return function(name)
        local libs = loadedLibs[env]
        if libs[name] ~= nil then return libs[name] end
        local found = builtins[name]
        if not found then
            for _, root in ipairs(roots) do
                found = loadModule(env, root .. name:gsub("%.", "/") .. ".lua")
                if found then break end
            end
        end
        if not found then
            say("warn", "require('" .. name .. "') isn't in the loaded files, using an empty stand-in")
            found = stub
        end
        libs[name] = found
        return found
    end
end
VE.require = makeRequire(VE, {"", "lua/", "lua/vehicle/", "lua/common/", "lua/common/libs/"})
GE.require = makeRequire(GE, {"", "lua/", "lua/ge/", "lua/common/", "lua/common/libs/"})

local screens = {}
local textures = {}
local function sendScreen(name, fn, data)
    host.call(tostring(name), fn, data == nil and "" or jsonEncode(data))
end
function textures.create(name, path, w, h, fps)
    screens[name] = {name = name, path = path, w = w, h = h}
    host.create(name, clean((tostring(path):gsub("^local://local/", ""))), w or 1024, h or 512)
end
function textures.call(name, fn, data) sendScreen(name, fn, data) end
function textures.new(name, path, w, h, fps)
    textures.create(name, path, w, h, fps)
    return {
        callJS = function(_, fn, data) sendScreen(name, fn, data) end,
        streamJS = function(_, _, fn, data) sendScreen(name, fn, data) end,
        delete = nop,
        webViewName = name
    }
end
textures.streamJS = function(name, _, fn, data) sendScreen(name, fn, data) end
builtins.htmlTexture = textures
VE.htmlTexture = textures

settings = {
    getValue = function(k, default)
        if k == "uiUnitLength" then return inputs.metric == false and "imperial" or "metric" end
        if k == "uiUnitTemperature" then return inputs.metric == false and "f" or "c" end
        if k == "uiUnitPressure" then return inputs.metric == false and "psi" or "bar" end
        if k == "uiUnitVolume" then return inputs.metric == false and "gal" or "l" end
        if k == "uiUnitConsumptionRate" then return inputs.metric == false and "imperial" or "metric" end
        if k == "uiUnitPower" then return "hp" end
        if k == "uiUnitTorque" then return inputs.metric == false and "imperial" or "metric" end
        return default
    end,
    setValue = nop
}
guihooks = withStub({
    message = function(m) say("print", "game message: " .. tostring(type(m) == "table" and (m.txt or serialize(m)) or m)) end,
    trigger = nop,
    queueStream = nop
})

local queues = {[GE] = {}, [VE] = {}}
local function queue(env, code) local q = queues[env] q[#q + 1] = code end
local function flush(env, where)
    local q = queues[env]
    queues[env] = {}
    for i = 1, #q do
        if type(q[i]) == "function" then guard(where, q[i]) else runString(env, q[i], where) end
    end
end

local ev = {}
VE.electrics = withStub({values = ev, disabledValues = {}})
local electrics = VE.electrics
local ignitionDown = 0
function electrics.setIgnitionLevel(l)
    ev.ignitionLevel = clamp(l, 0, 3)
    inputs.ignition = ev.ignitionLevel
end
function electrics.toggleIgnitionLevelOnDown()
    electrics.setIgnitionLevel(ev.ignitionLevel >= 2 and 0 or ev.ignitionLevel + 1)
end
electrics.toggleIgnitionLevelOnUp = nop
function electrics.toggle_warn_signal()
    inputs.hazard = not inputs.hazard
end
function electrics.toggle_left_signal() inputs.left = not inputs.left inputs.right = false end
function electrics.toggle_right_signal() inputs.right = not inputs.right inputs.left = false end
function electrics.toggle_lights() inputs.lights = (num(inputs.lights) + 1) % 3 end
function electrics.setLightsState(n) inputs.lights = n end
function electrics.toggle_fog_lights() ev.fog = 1 - num(ev.fog) end
electrics.horn = nop

local curves = {}
local function torqueData(maxTorque, maxRPM)
    local key = maxTorque .. "|" .. maxRPM
    if curves[key] then return curves[key] end
    local d = {maxTorque = maxTorque, maxRPM = maxRPM, maxPower = 0, curves = {{torque = {}, power = {}, name = "bench"}}}
    for r = 0, maxRPM do
        local x = r / maxRPM
        local t = maxTorque * math.min(1, 0.35 + x * 2.6) * (x > 0.72 and 1 - (x - 0.72) * 1.1 or 1)
        local p = t * r * 0.104719755 / 735.499
        d.curves[1].torque[r] = t
        d.curves[1].power[r] = p
        if p > d.maxPower then
            d.maxPower = p
            d.maxPowerRPM = r
        end
    end
    curves[key] = d
    return d
end

local function device(kind, name, extra)
    local d = {type = kind, name = name, inputAV = 0, outputAV1 = 0, outputTorque1 = 0, engineLoad = 0,
        throttle = 0, regenThrottle = 0, children = {}, gearIndex = 0, mode = "drive", idleAV = 70,
        maxRPM = 7200, maxAV = 754, hasFuel = true, isBroken = false, isDisabled = false, isStalled = false,
        starterEngagedCoef = 0, ignitionCoef = 1, motorDirection = 1}
    for k, v in pairs(extra or {}) do d[k] = v end
    return withStub(d)
end
local engine = device("combustionEngine", "mainEngine", {maxTorque = 750})
function engine:getTorqueData() return torqueData(750, 7200) end
local motor = device("electricMotor", "eMotor", {maxTorque = 280, maxRPM = 7200})
function motor:getTorqueData() return torqueData(280, 7200) end
local gearbox = device("automaticGearbox", "gearbox")
local devices = {mainEngine = engine, eMotor = motor, gearbox = gearbox}
VE.powertrain = withStub({
    getDevice = function(n)
        if not devices[n] then devices[n] = device("shaft", n) end
        return devices[n]
    end,
    getDevices = function() return devices end,
    getDevicesByType = function(t)
        local out = {}
        for _, d in pairs(devices) do if d.type == t then out[#out + 1] = d end end
        return out
    end,
    getDevicesByCategory = function(t) return {t == "engine" and engine or gearbox} end
})
local storages = {
    mainTank = {type = "fuelTank", name = "mainTank", energyDensity = 42.7e6, fuelLiquidDensity = 0.75, capacity = 60},
    mainBattery = {type = "electricBattery", name = "mainBattery", energyCapacity = 67e6, storedEnergy = 40e6, energyDensity = 1, fuelLiquidDensity = 1}
}
storages.mainTank.energyCapacity = 60 * 0.75 * 42.7e6
VE.energyStorage = withStub({
    getStorage = function(n) return storages[n] or storages.mainTank end,
    getStorages = function() return storages end
})
VE.playerInfo = {anyPlayerSeated = true, firstPlayerSeated = true, seatedPlayers = {[0] = true}}
VE.sensors = withStub({gx = 0, gy = 0, gz = -9.81, gx2 = 0, gy2 = 0, gz2 = -9.81})
VE.wheels = withStub({wheels = {}, wheelRotators = {}})
for i, n in ipairs({"FL", "FR", "RL", "RR"}) do
    VE.wheels.wheels[i - 1] = {name = n, pressureGroup = "_tireL_" .. n, angularVelocity = 0, wheelSpeed = 0, brakeSurfaceTemperature = 90, brakeCoreTemperature = 80, lastSlip = 0, isTireDeflated = false, radius = 0.35, brakeThermalEfficiency = 1}
end
VE.damageTracker = {getDamage = function(group) return group == "body" and 0 or false end, setDamage = nop, registerDamageUpdateCallback = nop}
VE.beamstate = withStub({deformGroupDamage = {}, damage = 0})
VE.sounds = withStub({createSoundObj = function(path, _, name) return {obj = path, name = name} end})
VE.input = withStub({
    state = {},
    event = nop,
    toggleEvent = function(n)
        if n == "parkingbrake" then inputs.parkingbrake = not inputs.parkingbrake end
    end
})
VE.mapmgr = withStub({objects = {}, mapData = nil, getObjects = function() return {} end})
VE.objectId = 1
VE.v = {
    vehicleDirectory = "",
    data = {activePartsData = {}, activeParts = {}, pressureGroups = {_tireL_FL = 1, _tireL_FR = 2, _tireL_RL = 3, _tireL_RR = 4}},
    config = {}
}

local pos = vec3(0, 0, 0)
local heading = 0
local soundNames = {}
local obj = withStub({})
VE.obj = obj
function obj:queueGameEngineLua(code) queue(GE, code) end
function obj:queueLuaCommand(code) queue(VE, code) end
function obj:queueObjectLuaCommand(_, code) queue(VE, code) end
function obj:getUpdateUIflag() return true end
function obj:getPositionXYZ() return pos.x, pos.y, pos.z end
function obj:getPosition() return vec3(pos) end
function obj:getDirectionVector() return vec3(-math.sin(heading), math.cos(heading), 0) end
function obj:getDirectionVectorUp() return vec3(0, 0, 1) end
function obj:getDirectionVectorXYZ() return -math.sin(heading), math.cos(heading), 0 end
function obj:getDirectionVectorUpXYZ() return 0, 0, 1 end
function obj:getFrontPosition() return pos + self:getDirectionVector() * 2.4 end
function obj:getObjectCenterPosition() return nil end
function obj:getRollPitchYaw() return 0, 0, heading end
obj.getRollPitchYawRad = obj.getRollPitchYaw
function obj:getRollPitchYawAngularVelocity() return 0, 0, 0 end
function obj:getVelocity() return self:getDirectionVector() * num(ev.wheelspeed) end
function obj:getEnvTemperature() return num(inputs.outside) + 273.15 end
function obj:getEnvPressure() return 101325 end
function obj:getGroupPressure() return 101325 + num(inputs.tyre or 2.4) * 100000 end
function obj:getAirflowSpeed() return num(ev.wheelspeed) end
function obj:getGroundSpeed() return num(ev.wheelspeed) end
function obj:getAltitude() return 120 end
function obj:getID() return 1 end
obj.getId = obj.getID
function obj:createSFXSource(path, _, name) soundNames[name] = path return name end
obj.createSFXSource2 = obj.createSFXSource
function obj:playSFX(o) host.sound(tostring(soundNames[o] or o), 1) end
function obj:playSFXOnce(o) host.sound(tostring(soundNames[o] or o), 1) end
function obj:stopSFX(o) host.sound(tostring(soundNames[o] or o), 0) end
obj.cutSFX = nop
obj.setVolumePitch = nop
function obj:isPlayingSFX() return false end

local loadedControllers = {}
local controllerOrder = {}
local dummyControllers = {}
local controller = withStub({})
VE.controller = controller
function controller.getControllerSafe(n)
    if loadedControllers[n] then return loadedControllers[n] end
    if not dummyControllers[n] then dummyControllers[n] = withStub({name = n, setParameters = nop}) end
    return dummyControllers[n]
end
function controller.getController(n) return controller.getControllerSafe(n) end
function controller.getControllersByType() return {} end
function controller.getAllControllers() return loadedControllers end
controller.mainController = withStub({
    getState = function() return {grb_bhv = "arcade", grb_mde = "D"} end,
    engineInfo = {[5] = 7200}
})

local vehicleExtensions = {}
local vehicleOrder = {}
VE.extensions = setmetatable({
    load = nop,
    reload = nop,
    hook = function(fn, ...)
        for _, n in ipairs(vehicleOrder) do
            local m = vehicleExtensions[n]
            if type(m[fn]) == "function" then guard(n .. "." .. fn, m[fn], ...) end
        end
    end
}, {__index = function(_, k) return vehicleExtensions[k] end})

local gameExtensions = {}
local gameOrder = {}
local songs = {
    {name = "Night Bus Home", artist = "The Placeholders", album = "Test Pressing", cover = "/screenbench/cover1.svg", ms = 214000},
    {name = "Idle at 700", artist = "Bench Warmer", album = "Dyno Day", cover = "/screenbench/cover2.svg", ms = 187000},
    {name = "Loft Conversion", artist = "Sample & Hold", album = "Fake Data", cover = "/screenbench/cover3.svg", ms = 241000}
}
local music = {index = 1, at = 42000, volume = 35}
local function skip(n)
    music.index = (music.index - 1 + n) % #songs + 1
    music.at = 0
end
local fakeSpotify = withStub({
    is_connected = function() return inputs.music ~= false end,
    reconnect = nop,
    set_warning = nop,
    set_volume = function(v) if type(v) == "number" then music.volume = clamp(v, 0, 100) end end,
    next = function() skip(1) end,
    skip_to_next = function() skip(1) end,
    next_song = function() skip(1) end,
    previous = function() skip(-1) end,
    skip_to_previous = function() skip(-1) end,
    previous_song = function() skip(-1) end,
    pause = function() music.paused = true end,
    play = function() music.paused = false end,
    resume = function() music.paused = false end,
    get_active_device = function() return {device = {volume_percent = music.volume, name = "Bench"}} end,
    get_song = function()
        local s = songs[music.index]
        return {is_playing = not music.paused, progress_ms = math.floor(music.at), item = {name = s.name, duration_ms = s.ms,
            artists = {{name = s.artist}}, album = {name = s.album, href = s.cover, artists = {{name = s.artist}}, images = {{url = s.cover}}}}}
    end
})
gameExtensions.spotify = fakeSpotify
GE.spotify = fakeSpotify

local benchMap = {nodes = {}}
do
    local size, step = 7, 90
    local function id(x, y) return "n" .. x .. "_" .. y end
    for x = 0, size do
        for y = 0, size do
            local px = (x - size / 2) * step + math.random(-22, 22)
            local py = (y - size / 2) * step + math.random(-22, 22)
            benchMap.nodes[id(x, y)] = {pos = vec3(px, py, 0), radius = (x % 3 == 1) and 5 or 3, links = {}}
        end
    end
    for x = 0, size do
        for y = 0, size do
            local n = benchMap.nodes[id(x, y)]
            if x < size and (x + y) % 5 ~= 0 then n.links[id(x + 1, y)] = {drivability = 1, speedLimit = 17.3, lanes = "-+", inRadius = 3.5, outRadius = 3.5} end
            if y < size and (x * 2 + y) % 7 ~= 0 then n.links[id(x, y + 1)] = {drivability = x % 3 == 1 and 1 or 0.8, speedLimit = 17.3, lanes = "-+", inRadius = 3.5, outRadius = 3.5} end
        end
    end
end
GE.map = withStub({
    getMap = function() return benchMap end,
    findClosestRoad = function() return "n1_1", "n1_2", 1 end
})
gameExtensions.ui_uiNavi = withStub({
    requestVehicleDashboardMap = function(name, fn)
        local nodes = {}
        for k, n in pairs(benchMap.nodes) do
            nodes[k] = {pos = {n.pos.x, n.pos.y, 0}, radius = n.radius, links = n.links}
        end
        sendScreen(name, fn or "initMap", {nodes = nodes, terrainOffset = {-512, -512}, terrainSize = {1024, 1024}, squareSize = 1})
    end
})
gameExtensions.core_environment = withStub({getFogDensity = function() return 0.0005 end, getTimeOfDay = function() return {time = 0.1, play = false} end, getLightState = function() return {} end})
gameExtensions.core_camera = withStub({isCameraInside = function() return true end})

local function loadGameExtension(name)
    local path = "lua/ge/extensions/" .. name
    local m = loadModule(GE, path .. ".lua")
    local probe = path
    while not m do
        local cut = probe:find("_", #"lua/ge/extensions/", true)
        if not cut then break end
        probe = probe:sub(1, cut - 1) .. "/" .. probe:sub(cut + 1)
        m = loadModule(GE, probe .. ".lua")
    end
    if type(m) ~= "table" then return nil end
    if not gameExtensions[name] then gameOrder[#gameOrder + 1] = name end
    gameExtensions[name] = m
    GE[name] = m
    if m.onInit then guard(name .. ".onInit", m.onInit) end
    if m.onExtensionLoaded then guard(name .. ".onExtensionLoaded", m.onExtensionLoaded) end
    return m
end
GE.extensions = setmetatable({
    load = function(n) if type(n) == "string" then return loadGameExtension((n:gsub("/", "_"))) end end,
    reload = function(n) return loadGameExtension(n) end,
    unload = function(n) gameExtensions[n] = nil GE[n] = nil end,
    isExtensionLoaded = function(n) return gameExtensions[n] ~= nil end,
    hook = nop
}, {__index = function(_, k)
    if gameExtensions[k] then return gameExtensions[k] end
    if type(k) == "string" and k:find("_") then
        local m = loadGameExtension(k)
        if m then return m end
        if k:find("^core_") or k:find("^ui_") or k:find("^gameplay_") then return stub end
    end
    return nil
end})
getmetatable(GE).__index = function(_, k)
    if _G[k] ~= nil then return _G[k] end
    return gameExtensions[k]
end

local axes = {[0] = vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)}
local boxMeta = {}
boxMeta.__index = boxMeta
function boxMeta:set2(mat, size)
    self.center = vec3(mat.position or vec3())
    self.half = vec3(size) * 0.5
    zones[#zones + 1] = {x = self.center.x, z = self.center.z, w = self.half.x * 2, h = self.half.z * 2, menu = zoneOwner}
    self.zone = zones[#zones]
end
boxMeta.set = boxMeta.set2
function boxMeta:getCenter() return vec3(self.center) end
function boxMeta:getHalfExtents() return vec3(self.half) end
function boxMeta:getAxis(i) return vec3(axes[i]) end
function boxMeta:getPoint() return vec3(self.center) end
function boxMeta:isContained() return false end
function OrientedBox3F() return setmetatable({center = vec3(), half = vec3()}, boxMeta) end
local matMeta = {}
matMeta.__index = matMeta
function matMeta:setPosition(p) self.position = vec3(p) end
function matMeta:getPosition() return vec3(self.position) end
function matMeta:getColumn(i) return vec3(axes[i] or self.position) end
matMeta.setColumn = nop
function MatrixF() return setmetatable({position = vec3()}, matMeta) end

function intersectsRay_OBB(origin, dir, center, a, b, c)
    local near, far = -math.huge, math.huge
    local d = center - origin
    for _, axis in ipairs({a, b, c}) do
        local l2 = axis:dot(axis)
        local e, f = axis:dot(d), axis:dot(dir)
        if math.abs(f) > 1e-12 then
            local t1, t2 = (e - l2) / f, (e + l2) / f
            if t1 > t2 then t1, t2 = t2, t1 end
            near, far = math.max(near, t1), math.min(far, t2)
            if near > far or far < 0 then return math.huge, -math.huge end
        elseif -e - l2 > 0 or -e + l2 < 0 then
            return math.huge, -math.huge
        end
    end
    return near, far
end

local vehicle = withStub({})
local vehicleBox = setmetatable({center = vec3(), half = vec3(1, 2.5, 0.7)}, boxMeta)
function vehicle:queueLuaCommand(code) queue(VE, code) end
function vehicle:getPosition() return vec3() end
function vehicle:getSpawnWorldOOBB() return vehicleBox end
function vehicle:getRefNodeMatrix() return MatrixF() end
function vehicle:getDirectionVector() return vec3(0, 1, 0) end
function vehicle:getDirectionVectorUp() return vec3(0, 0, 1) end
function vehicle:getRotation() return quat() end
function vehicle:getVelocity() return vec3(0, num(ev.wheelspeed), 0) end
function vehicle:getID() return 1 end
vehicle.getId = vehicle.getID
function vehicle:getJBeamFilename() return vehicleDir end
GE.be = withStub({})
function GE.be:getPlayerVehicle() return vehicle end
function GE.be:getObjectByID() return vehicle end
function GE.be:getObject() return vehicle end
function GE.be:getObjectCount() return 1 end
function GE.be:getPlayerVehicleID() return 1 end
function GE.be:queueAllObjectLua(code) queue(VE, code) end
function GE.be:queueObjectLua(_, code) queue(VE, code) end
GE.getPlayerVehicle = function() return vehicle end
GE.getObjectByID = function() return vehicle end
GE.scenetree = withStub({findObject = function() return nil end, findObjectById = function() return vehicle end})
GE.Engine = stub
GE.Steam = stub
GE.TorqueScriptLua = stub
GE.debugDrawer = withStub({
    drawTextAdvanced = function(_, _, text)
        local z = zones[#zones]
        if z then z.label = tostring(text) end
    end
})
GE.ui_imgui = withStub({
    IsMouseClicked = function(b) return b == 0 and mouse.clicked end,
    IsMouseDown = function(b) return b == 0 and mouse.down or false end,
    IsMouseReleased = function(b) return b == 0 and mouse.released or false end,
    GetIO = function() return {MouseWheel = mouse.wheel, WantCaptureMouse = false} end
})
GE.getCameraPosition = function() return vec3(mouse.x, -0.9, mouse.z) end
GE.getCameraMouseRay = function() return {pos = vec3(mouse.x, -0.9, mouse.z), dir = vec3(0, 1, 0)} end
GE.openWebBrowser = function(u) say("warn", "the mod wanted to open " .. tostring(u)) end
GE.castRay = function() return nil end
GE.castRayStatic = function() return 1000 end
GE.cameraMouseRayCast = function() return nil end

local fakeModules = {
    environmentData = function()
        return {time = os.date("%H:%M"), temperatureEnv = num(inputs.outside)}
    end,
    combustionEngineData = function()
        local use = num(ev.throttle) * 22 + 4
        return {currentFuelConsumption = use, averageFuelConsumption = 9.8, remainingRange = num(ev.fuel) * 600,
            fuelDisplay = ev.fuel, currentPower = num(ev.throttle) * 420, currentTorque = num(ev.throttle) * 600}
    end,
    electricMotorData = function()
        return {currentPower = num(ev.throttle) * 180, averagePower = 40, currentTorque = num(ev.throttle) * 280,
            remainingRange = num(inputs.battery) * 60, remainingPower = num(inputs.battery), averageConsumption = 21, currentConsumption = 24}
    end,
    accelerationData = function()
        return {xSmooth = VE.sensors.gx2, ySmooth = VE.sensors.gy2, zSmooth = -9.81, xMax = 9, xMin = -9, yMax = 9, yMin = -9}
    end,
    tireData = function()
        local t = {pressures = {}, temperatures = {}}
        for _, n in ipairs({"FL", "FR", "RL", "RR"}) do
            t.pressures[n] = num(inputs.tyre or 2.4) * 100
            t.temperatures[n] = 45
        end
        return t
    end
}

local function genericScreen(kind)
    local M, screen, data = {type = "auxiliary"}, nil, {electrics = {}, powertrain = {}, customModules = {}}
    local wanted, links, modules = {}, {}, {}
    local everything = kind ~= "generic"
    function M.init(d)
        local cfg = d
        if type(d.configuration) == "table" then cfg = deepcopy(d.configuration) end
        for k, x in pairs(d) do
            if type(k) == "string" and k:find("^configuration_") and type(x) == "table" then tableMergeRecursive(cfg, x) end
        end
        local name = cfg.materialName or d.screenMaterialName or cfg.screenMaterialName or ("@" .. tostring(d.name))
        local path = cfg.htmlPath or d.htmlFilePath or d.htmlPath
        if not path then
            say("warn", "a " .. kind .. " screen called " .. tostring(d.name) .. " has no HTML path in this config")
            return
        end
        screen = textures.new(name, path, cfg.displayWidth or d.textureWidth or 512, cfg.displayHeight or d.textureHeight or 256)
        local show = {displayData = d.displayData}
        for k, x in pairs(d) do
            if type(k) == "string" and k:find("^displayData") and type(x) == "table" then
                for _, e in ipairs(x.electrics or {}) do wanted[#wanted + 1] = e end
                for i, e in ipairs(x.powertrain or {}) do if i > 1 then links[#links + 1] = e end end
                for i, e in ipairs(x.customModules or {}) do if i > 1 then modules[#modules + 1] = e end end
            end
        end
        local setup = deepcopy(cfg)
        setup.uiUnitLength = settings.getValue("uiUnitLength")
        setup.uiUnitTemperature = settings.getValue("uiUnitTemperature")
        setup.uiUnitVolume = settings.getValue("uiUnitVolume")
        setup.uiUnitPressure = settings.getValue("uiUnitPressure")
        setup.uiUnitConsumptionRate = settings.getValue("uiUnitConsumptionRate")
        setup.unit = settings.getValue("uiUnitLength")
        screen:callJS("setup", setup)
        if kind == "navigator" then
            queue(GE, string.format('extensions.ui_uiNavi.requestVehicleDashboardMap(%q, "map.setData")', name))
        end
    end
    function M.updateGFX()
        if not screen then return end
        if kind == "navigator" then
            local d = obj:getDirectionVector()
            screen:callJS("map.updateData", {x = pos.x, y = pos.y, rotation = math.deg(heading), speed = ev.wheelspeed, ignitionLevel = ev.ignitionLevel})
            return
        end
        if everything then
            data.electrics = ev
            data.customModules = {environmentData = fakeModules.environmentData(), combustionEngineData = fakeModules.combustionEngineData()}
        else
            for _, k in ipairs(wanted) do data.electrics[k] = ev[k] end
            for _, r in ipairs(links) do
                data.powertrain[r[1]] = data.powertrain[r[1]] or {}
                data.powertrain[r[1]][r[2]] = VE.powertrain.getDevice(r[1])[r[2]]
            end
            for _, r in ipairs(modules) do
                local f = fakeModules[r[1]]
                data.customModules[r[1]] = f and f() or {}
                if r[2] and data.customModules[r[1]][r[2]] == nil then data.customModules[r[1]][r[2]] = 0 end
            end
        end
        screen:callJS("updateData", data)
    end
    function M.setParameters(p)
        if screen and p.modeName and p.modeColor then
            screen:callJS("updateMode", {modeName = p.modeName, modeColor = p.modeColor, txt = p.modeName, col = p.modeColor})
        end
    end
    return M
end
local builtinControllers = {
    ["gauges/genericGauges"] = "generic",
    etkGauges = "etk",
    ["gauges/etkGauges"] = "etk",
    beamNavigator = "navigator"
}

local function num01(b) return b and 1 or 0 end
local blink = 0
local applied = {}
local function changed(key, value)
    if applied[key] == value then return false end
    applied[key] = value
    return true
end

local function updateCar(dt)
    blink = (blink + dt) % 0.8
    local on = blink < 0.4 and 1 or 0
    if changed("ignition", inputs.ignition) then ev.ignitionLevel = num(inputs.ignition) end
    if changed("parkingbrake", inputs.parkingbrake) then
        ev.parkingbrake = num01(inputs.parkingbrake)
        ev.parkingbrake_input = ev.parkingbrake
    end
    if changed("hazard", inputs.hazard) then ev.hazard_enabled = num01(inputs.hazard) end
    if changed("lights", inputs.lights) then ev.lights_state = num(inputs.lights) end
    local running = ev.ignitionLevel >= 2
    local speed = num(inputs.speed) / 3.6
    local rpm = running and num(inputs.rpm) or 0
    local throttle, brake = num(inputs.throttle), num(inputs.brake)
    ev.engineRunning = num01(running)
    ev.running = running
    ev.ignition = ev.ignitionLevel > 0
    ev.wheelspeed, ev.airspeed, ev.virtualAirspeed, ev.avgWheelAV = speed, speed, speed, speed / 0.35
    ev.rpm, ev.rpmTacho, ev.rpmspin = rpm, rpm, rpm * 6 % 360
    ev.idlerpm, ev.maxrpm = 700, 7200
    ev.throttle, ev.throttle_input = throttle, throttle
    ev.brake, ev.brake_input, ev.brakelights = brake, brake, num01(brake > 0.05)
    ev.steering_input = num(inputs.steering)
    ev.steering = -num(inputs.steering) * 450
    VE.input.steering, VE.input.throttle, VE.input.brake = num(inputs.steering), throttle, brake
    VE.input.clutch, VE.input.parkingbrake = 0, num01(inputs.parkingbrake)
    ev.clutch, ev.clutch_input, ev.clutchRatio = 0, 0, 1
    ev.fuel = num(inputs.fuel)
    ev.fuelCapacity, ev.fuelVolume = 60, ev.fuel * 60
    ev.lowfuel = ev.fuel < 0.1
    ev.watertemp, ev.oiltemp, ev.oil = num(inputs.water), num(inputs.oil), 0
    ev.boost, ev.boostMax, ev.turboBoost, ev.turboBoostMax = throttle * 18, 22, throttle * 18, 22
    ev.engineLoad, ev.electricalLoadCoef = throttle, 1
    ev.checkengine, ev.lowpressure = inputs.checkengine and true or false, 0
    ev.gear = inputs.gear or "P"
    ev.gearIndex = ev.gear == "R" and -1 or tonumber((ev.gear:match("%d+"))) or (ev.gear == "D" and clamp(math.floor(num(inputs.speed) / 32) + 1, 1, 8)) or 0
    ev.gear_A = ({P = 0, R = 0.2, N = 0.4, D = 0.6, S = 0.8, M = 1})[ev.gear:sub(1, 1)] or 0
    ev.gear_M, ev.gearboxMode = ev.gearIndex, "arcade"
    ev.reverse = num01(ev.gear == "R")
    ev.gear_R = ev.reverse
    ev.lights = ev.lights_state
    ev.lowbeam = num01(ev.lights_state == 1)
    ev.highbeam = num01(ev.lights_state == 2)
    ev.lowhighbeam = num01(ev.lights_state > 0)
    ev.fog = num(ev.fog)
    local hazard = ev.hazard_enabled == 1
    ev.hazard = hazard and on or 0
    ev.signal_left_input = num01(inputs.left or hazard)
    ev.signal_right_input = num01(inputs.right or hazard)
    ev.signal_L = ev.signal_left_input * on
    ev.signal_R = ev.signal_right_input * on
    ev.esc, ev.tcs, ev.abs = 0, 0, 0
    ev.escActive, ev.tcsActive, ev.absActive = false, false, false
    ev.hasABS, ev.hasESC, ev.hasTCS = true, true, true
    ev.odometer = num(ev.odometer) == 0 and 18342000 or ev.odometer + speed * dt
    ev.trip = num(ev.trip) + speed * dt
    ev.cruiseControlActive = ev.cruiseControlActive or 0
    ev.altitude = 120
    ev.doorFLCoupler_notAttached = 0

    local av = rpm * 0.104719755
    engine.outputAV1, engine.inputAV = av, av
    engine.outputTorque1 = running and throttle * 700 or 0
    engine.engineLoad = running and throttle or 0
    motor.outputAV1 = av
    motor.outputTorque1 = throttle * 240
    motor.engineLoad, motor.throttle = throttle, throttle
    motor.regenThrottle = throttle < 0.02 and speed > 2 and 0.3 or 0
    gearbox.gearIndex = ev.gearIndex
    storages.mainTank.storedEnergy = ev.fuel * storages.mainTank.energyCapacity
    storages.mainTank.remainingRatio = ev.fuel
    storages.mainBattery.storedEnergy = num(inputs.battery) * storages.mainBattery.energyCapacity
    storages.mainBattery.remainingRatio = num(inputs.battery)
    VE.sensors.gx2 = num(inputs.steering) * math.min(speed / 6, 9)
    VE.sensors.gy2 = (throttle - brake * 1.6) * 5
    VE.sensors.gx, VE.sensors.gy = VE.sensors.gx2, VE.sensors.gy2
    heading = heading - num(inputs.steering) * speed * dt * 0.05
    local d = obj:getDirectionVector()
    pos = vec3((pos.x + d.x * speed * dt + 512) % 1024 - 512, (pos.y + d.y * speed * dt + 512) % 1024 - 512, 0)
    if not music.paused then music.at = music.at + dt * 1000 end
    if music.at > songs[music.index].ms then skip(1) end
end

local function callLua(m, name, fn, ...)
    if m and type(m[fn]) == "function" then return guard(name .. "." .. fn, m[fn], ...) end
end

function bench_start(json)
    local cfg = jsonDecode(json)
    inputs = cfg.inputs
    vehicleDir = cfg.vehicle
    VE.v.vehicleDirectory = "/vehicles/" .. vehicleDir .. "/"
    tableMerge(VE.v.data, cfg.data or {})
    for _, n in ipairs(cfg.parts or {}) do
        VE.v.data.activePartsData[n] = {partName = n}
        VE.v.data.activeParts[n] = n
    end
    updateCar(0.016)
    for _, path in ipairs(cfg.extensions or {}) do
        local m = loadModule(VE, path)
        if type(m) == "table" then
            local name = path:match("([^/]+)%.lua$")
            vehicleExtensions[name] = m
            vehicleOrder[#vehicleOrder + 1] = name
            VE[name] = m
            m.__name = name
        end
    end
    for _, c in ipairs(cfg.controllers or {}) do
        local data = tableMergeRecursive(deepcopy(VE.v.data[c.name] or {}), c.options or {})
        data.name = c.name
        local m
        if c.path then m = loadModule(VE, c.path) end
        if not m and builtinControllers[c.file] then m = genericScreen(builtinControllers[c.file]) end
        if type(m) == "table" then
            m.name = c.name
            loadedControllers[c.name] = m
            controllerOrder[#controllerOrder + 1] = c.name
            callLua(m, c.name, "init", data)
            c.data = data
        end
    end
    for _, c in ipairs(cfg.controllers or {}) do
        callLua(loadedControllers[c.name], c.name, "initSecondStage", c.data)
    end
    for _, n in ipairs(vehicleOrder) do callLua(vehicleExtensions[n], n, "onExtensionLoaded") end
    for _, n in ipairs(vehicleOrder) do callLua(vehicleExtensions[n], n, "onInit") end
    for _, c in ipairs(cfg.controllers or {}) do
        callLua(loadedControllers[c.name], c.name, "initLastStage", c.data)
    end
end

local function setMode(name)
    local modes = VE.v.data.driveModes and VE.v.data.driveModes.modes
    local mode = modes and modes[name]
    if not mode then return end
    ev.driveMode = name
    for _, row in ipairs(mode.settings or {}) do
        local o = row[2]
        if type(o) == "table" then
            if row[1] == "controller" and o.controllerName then
                local m = loadedControllers[o.controllerName]
                if m and m.setParameters then guard(o.controllerName .. ".setParameters", m.setParameters, deepcopy(o)) end
            elseif row[1] == "electricsValue" and o.electricsName then
                ev[o.electricsName] = o.value
            end
        end
    end
end
function bench_mode(name) queue(VE, function() setMode(name) end) end

function bench_input(json)
    for k, v in pairs(jsonDecode(json)) do inputs[k] = v end
end
function bench_run(where, code) queue(where == "ge" and GE or VE, code) end
function bench_ask(where, code, id)
    local env = where == "ge" and GE or VE
    queue(env, function()
        local f = loadstring("return " .. code, "=page call") or loadstring(code, "=page call")
        if not f then return host.reply(id, "null") end
        setfenv(f, env)
        local _, r = guard("page call", f)
        host.reply(id, jsonEncode(r))
    end)
end
function bench_electric(name, json)
    ev[name] = jsonDecode(json)
end

local zonesOn = false
function bench_zones(on)
    if on == zonesOn then return end
    zonesOn = on
    for _, n in ipairs(gameOrder) do
        local m = gameExtensions[n]
        if m and m.toggleDebugMode and m.gotButtonClicked then guard(n .. ".toggleDebugMode", m.toggleDebugMode) end
    end
end

local ownerSet = {}
function bench_tick(dt, x, z, click, down, released, wheel)
    time = time + dt
    frame = frame + 1
    mouse.x, mouse.z = x, z
    mouse.clicked, mouse.down, mouse.released, mouse.wheel = click, down, released, wheel
    zones = {}
    debug.sethook(function() error("gave up on a script that ran far too long", 2) end, "", 60000000)
    for _, n in ipairs(gameOrder) do
        local m = gameExtensions[n]
        if m and m.gotButtonClicked and not ownerSet[m] then
            local inner = m.gotButtonClicked
            ownerSet[m] = true
            m.gotButtonClicked = function(menu, page, ...)
                zoneOwner = tostring(menu)
                return inner(menu, page, ...)
            end
        end
    end
    flush(GE, "game Lua")
    for _, n in ipairs(gameOrder) do
        callLua(gameExtensions[n], n, "onUpdate", dt, dt, dt)
        callLua(gameExtensions[n], n, "updateGFX", dt)
    end
    updateCar(dt)
    flush(VE, "vehicle Lua")
    for _, n in ipairs(controllerOrder) do callLua(loadedControllers[n], n, "updateGFX", dt) end
    for _, n in ipairs(vehicleOrder) do callLua(vehicleExtensions[n], n, "updateGFX", dt) end
    debug.sethook()
    if frame % 12 == 0 or #zones > 0 then
        host.state(jsonEncode({ignition = ev.ignitionLevel, hazard = inputs.hazard or false, left = inputs.left or false,
            right = inputs.right or false, lights = inputs.lights, parkingbrake = ev.parkingbrake == 1,
            mode = ev.driveMode or "", zones = zones}))
    end
end

function bench_values()
    local names = {}
    for k in pairs(ev) do names[#names + 1] = tostring(k) end
    table.sort(names)
    local out = {}
    for i, k in ipairs(names) do
        local v = ev[k]
        if v == stub then v = nil end
        out[i] = {k, type(v) == "table" and serialize(v) or v}
    end
    return jsonEncode(out)
end
