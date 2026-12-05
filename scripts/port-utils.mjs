#!/usr/bin/env node
/* eslint-env node */
import { execFile, spawnSync } from 'node:child_process'
import net from 'node:net'
import { basename, dirname, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const __filename = fileURLToPath(import.meta.url)
const ROOT_DIR = resolve(__filename, '..', '..')

export const FRONTEND_PORT = 3002
export const WORKER_PORT = 3005

export const EMULATOR_PORT_ENTRIES = [
    { port: 4000, service: 'Firebase Emulator UI' },
    { port: 4400, service: 'Firebase Emulator Hub' },
    { port: 4500, service: 'Firebase Emulator Logging' },
    { port: 5000, service: 'Firebase Hosting Emulator' },
    { port: 5001, service: 'Firebase Functions Emulator' },
    { port: 8080, service: 'Firebase Firestore Emulator' },
    { port: 9099, service: 'Firebase Auth Emulator' },
    { port: 9150, service: 'Firebase Firestore WebSocket Emulator' },
    { port: 9199, service: 'Firebase Storage Emulator' }
]

export const EMULATOR_PORTS = EMULATOR_PORT_ENTRIES.map(entry => entry.port)

export const LOCAL_DEV_PORT_ENTRIES = [
    { port: FRONTEND_PORT, service: 'productboard-frontend' },
    ...EMULATOR_PORT_ENTRIES
]

export const LOCAL_DEV_PORTS = LOCAL_DEV_PORT_ENTRIES.map(entry => entry.port)

export const DEFAULT_PROBE_HOSTS = ['127.0.0.1', '0.0.0.0', '::1', '::']

const KNOWN_SERVICES_BY_PORT = new Map([
    [FRONTEND_PORT, 'productboard-frontend'],
    [WORKER_PORT, 'productboard-worker'],
    ...EMULATOR_PORT_ENTRIES.map(entry => [entry.port, entry.service])
])

const INTERACTIVE_SHELL_OR_IDE_RE = /^(?:powershell|pwsh|bash|sh|zsh|fish|wt|windowsterminal|conhost|explorer|code|antigravity|devenv|idea64)(?:\.exe)?$/i
const DEV_OR_EMULATOR_RE = /(?:webpack|http-server|firebase|emulators:start|cloud-firestore-emulator|start-emulators\.mjs|dev-local\.mjs|port-utils\.mjs|npm-cli\.js|\bnode(?:\.exe)?\b|\bjava(?:\.exe)?\b|\bcmd(?:\.exe)?\b)/i
const THIN_WRAPPER_CMD_RE = /(?:webpack|http-server|firebase|emulators:start|start-emulators\.mjs|dev-local\.mjs|npm-cli\.js|\bnpm\b|\bnpx\b)/i
const REPO_SEGMENT_RE = /(?:node_modules[\\/]webpack|packages[\\/](?:frontend|worker|functions)|firestore\.rules|scripts[\\/](?:dev-local|start-emulators)\.mjs)/i

export function normalizePortEntries(portEntries = LOCAL_DEV_PORT_ENTRIES) {
    const seen = new Set()
    const entries = []
    for (const item of portEntries) {
        const port = typeof item === 'number' ? item : Number(item?.port)
        if (!Number.isInteger(port) || port <= 0 || port > 65535 || seen.has(port)) {
            continue
        }
        seen.add(port)
        const service = (typeof item === 'object' && item?.service) || KNOWN_SERVICES_BY_PORT.get(port) || `port ${port}`
        entries.push({ port, service })
    }
    return entries
}

function normalizePathForMatch(value, caseInsensitive = process.platform === 'win32') {
    const slashNormalized = normalize(String(value || '')).replace(/\\/g, '/').replace(/\/+$/, '')
    return caseInsensitive ? slashNormalized.toLowerCase() : slashNormalized
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function containsRepoPath(text, rootDir = ROOT_DIR) {
    if (!text || !rootDir) {
        return false
    }
    const isWindowsStyle = /^[a-z]:/i.test(rootDir) || process.platform === 'win32'
    const normalizedRoot = normalizePathForMatch(rootDir, isWindowsStyle)
    const normalizedText = String(text).replace(/\\/g, '/').replace(/\/{2,}/g, '/')
    const haystack = isWindowsStyle ? normalizedText.toLowerCase() : normalizedText
    if (!normalizedRoot) {
        return false
    }
    const pattern = new RegExp(
        `(^|[\\s"'=;])${escapeRegExp(normalizedRoot)}(?=$|[\\s"'/:;\\\\])`,
        isWindowsStyle ? 'i' : ''
    )
    return pattern.test(haystack)
}

function hasForeignRepoIndicator(cmd, rootDir = ROOT_DIR) {
    if (!cmd) {
        return false
    }
    const isWindowsStyle = /^[a-z]:/i.test(rootDir) || process.platform === 'win32'
    const normalizedRoot = normalizePathForMatch(rootDir, isWindowsStyle)
    const parentDir = normalizePathForMatch(dirname(rootDir), isWindowsStyle)
    const repoBase = basename(rootDir)
    const normalizedCmd = String(cmd).replace(/\\/g, '/').replace(/\/{2,}/g, '/')

    const projectMatches = normalizedCmd.matchAll(/--project(?:_id)?(?:=|\s+)["']?([^\s"']+)["']?/gi)
    for (const match of projectMatches) {
        const proj = String(match[1] || '').trim()
        if (proj && proj !== 'caddrive-dev') {
            return true
        }
    }

    if (parentDir && parentDir.length > 3) {
        const siblingRe = new RegExp(
            `${escapeRegExp(parentDir)}/([^/\\s"':;]+)`,
            isWindowsStyle ? 'gi' : 'g'
        )
        for (const match of normalizedCmd.matchAll(siblingRe)) {
            const folder = match[1]
            const matchEqual = isWindowsStyle
                ? folder.toLowerCase() === repoBase.toLowerCase()
                : folder === repoBase
            if (folder && !matchEqual) {
                return true
            }
        }
    }

    const absPathRe = /"((?:[a-z]:\/|\/)[^"]+)"|'((?:[a-z]:\/|\/)[^']+)'|((?:[a-z]:\/|\/)[^\s"';]+)/gi
    for (const match of normalizedCmd.matchAll(absPathRe)) {
        const token = match[1] || match[2] || match[3] || ''
        const cmpToken = isWindowsStyle ? token.toLowerCase() : token
        if (REPO_SEGMENT_RE.test(cmpToken) && !cmpToken.startsWith(`${normalizedRoot}/`) && cmpToken !== normalizedRoot) {
            return true
        }
    }

    return false
}

function probeSingleHost(port, host, ipv6Only = false) {
    return new Promise(resolvePromise => {
        const server = net.createServer()
        server.unref()
        let settled = false
        const done = result => {
            if (!settled) {
                settled = true
                resolvePromise(result)
            }
        }
        server.once('error', err => {
            const code = err?.code || 'ERROR'
            if (code === 'EAFNOSUPPORT' || code === 'EADDRNOTAVAIL') {
                done({ host, ipv6Only, free: true, unsupported: true, code })
                return
            }
            done({ host, ipv6Only, free: false, code })
        })
        server.listen({ port, host, exclusive: true, ipv6Only }, () => {
            server.close(() => done({ host, ipv6Only, free: true }))
        })
    })
}

export async function checkPortFree(port, hosts = DEFAULT_PROBE_HOSTS) {
    const hostList = Array.isArray(hosts) ? hosts : [hosts]
    const busyHosts = []
    for (const host of hostList) {
        const variants = host === '::' ? [false, true] : [false]
        for (const ipv6Only of variants) {
            const result = await probeSingleHost(port, host, ipv6Only)
            if (!result.free) {
                busyHosts.push({ host: result.host, ipv6Only: result.ipv6Only, code: result.code })
            }
        }
    }
    return {
        port,
        free: busyHosts.length === 0,
        busyHosts,
        code: busyHosts[0]?.code
    }
}

export function parseNetstatOutput(output, ports) {
    const portSet = new Set(ports)
    const listeners = []
    const seen = new Set()
    const lines = String(output || '').split(/\r?\n/)
    for (const line of lines) {
        const trimmed = line.trim()
        if (!/^TCP\s+/i.test(trimmed)) {
            continue
        }
        const parts = trimmed.split(/\s+/)
        if (parts.length < 5) {
            continue
        }
        const localEndpoint = parts[1]
        const state = parts[3]
        const pid = Number(parts[4])
        if (!/^(?:LISTENING|LISTEN|ABHÖREN)$/i.test(state) && !/LISTEN/i.test(state)) {
            continue
        }
        const lastColon = localEndpoint.lastIndexOf(':')
        if (lastColon <= 0) {
            continue
        }
        const port = Number(localEndpoint.slice(lastColon + 1))
        if (!portSet.has(port) || !Number.isInteger(pid) || pid < 0) {
            continue
        }
        const localAddress = localEndpoint.slice(0, lastColon).replace(/^\[|\]$/g, '')
        const key = `${port}|${localAddress}|${pid}`
        if (!seen.has(key)) {
            seen.add(key)
            listeners.push({ port, localAddress, pid })
        }
    }
    return listeners
}

function toArray(value) {
    if (Array.isArray(value)) {
        return value
    }
    return value ? [value] : []
}

async function inspectWindowsPortOwners(ports) {
    const portArrayLiteral = ports.join(', ')
    const psScript = [
        `$targetPorts = @(${portArrayLiteral})`,
        '$listeners = @()',
        'if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {',
        '  $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $targetPorts -contains [int]$_.LocalPort } | ForEach-Object { [PSCustomObject]@{ port = [int]$_.LocalPort; localAddress = [string]$_.LocalAddress; pid = [int]$_.OwningProcess } })',
        '}',
        '$procs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object { [PSCustomObject]@{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; name = [string]$_.Name; cmd = [string]$_.CommandLine; exe = [string]$_.ExecutablePath } })',
        '[PSCustomObject]@{ listeners = $listeners; processes = $procs } | ConvertTo-Json -Compress -Depth 4'
    ].join('\n')

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
    let listeners = []
    let processes = []

    try {
        const { stdout } = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
            { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15000 }
        )
        const parsed = JSON.parse(String(stdout || '{}').trim() || '{}')
        listeners = toArray(parsed.listeners).map(item => ({
            port: Number(item.port),
            localAddress: String(item.localAddress || ''),
            pid: Number(item.pid)
        }))
        processes = toArray(parsed.processes).map(item => ({
            pid: Number(item.pid),
            ppid: Number(item.ppid || 0),
            name: String(item.name || ''),
            cmd: String(item.cmd || ''),
            exe: String(item.exe || '')
        }))
    } catch {
        // Fallback below via netstat
    }

    if (listeners.length === 0) {
        try {
            const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'TCP'], {
                windowsHide: true,
                maxBuffer: 8 * 1024 * 1024,
                timeout: 10000
            })
            listeners = parseNetstatOutput(stdout, ports)
        } catch {
            // ignore
        }
    }

    return { listeners, processes }
}

async function inspectPosixPortOwners(ports) {
    const portSet = new Set(ports)
    const listeners = []
    const seen = new Set()

    try {
        const { stdout } = await execFileAsync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'], {
            maxBuffer: 8 * 1024 * 1024,
            timeout: 10000
        })
        let currentPid = null
        for (const line of String(stdout || '').split(/\r?\n/)) {
            if (line.startsWith('p')) {
                currentPid = Number(line.slice(1))
            } else if (line.startsWith('n') && currentPid) {
                const raw = line.slice(1)
                const colonIdx = raw.lastIndexOf(':')
                if (colonIdx > -1) {
                    const port = Number(raw.slice(colonIdx + 1))
                    if (portSet.has(port)) {
                        const localAddress = raw.slice(0, colonIdx).replace(/^\[|\]$/g, '')
                        const key = `${port}|${localAddress}|${currentPid}`
                        if (!seen.has(key)) {
                            seen.add(key)
                            listeners.push({ port, localAddress, pid: currentPid })
                        }
                    }
                }
            }
        }
    } catch {
        // Fallback to ss if available
        try {
            const { stdout } = await execFileAsync('ss', ['-tlnp'], {
                maxBuffer: 8 * 1024 * 1024,
                timeout: 10000
            })
            for (const line of String(stdout || '').split(/\r?\n/)) {
                const addrMatch = line.match(/\s+([^\s]+):(\d+)\s+/)
                const pidMatch = line.match(/pid=(\d+)/)
                if (addrMatch && pidMatch) {
                    const port = Number(addrMatch[2])
                    const pid = Number(pidMatch[1])
                    if (portSet.has(port)) {
                        const localAddress = addrMatch[1].replace(/^\[|\]$/g, '')
                        const key = `${port}|${localAddress}|${pid}`
                        if (!seen.has(key)) {
                            seen.add(key)
                            listeners.push({ port, localAddress, pid })
                        }
                    }
                }
            }
        } catch {
            // ignore
        }
    }

    const processes = []
    try {
        const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,comm=,args='], {
            maxBuffer: 16 * 1024 * 1024,
            timeout: 10000
        })
        for (const line of String(stdout || '').split(/\r?\n/)) {
            const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/)
            if (m) {
                processes.push({
                    pid: Number(m[1]),
                    ppid: Number(m[2]),
                    name: m[3],
                    cmd: m[4] || '',
                    exe: ''
                })
            }
        }
    } catch {
        // ignore
    }

    return { listeners, processes }
}

export async function inspectPortOwners(ports) {
    const uniquePorts = [...new Set(ports.map(Number).filter(p => Number.isInteger(p) && p > 0))]
    if (uniquePorts.length === 0) {
        return { listeners: [], processes: [] }
    }
    if (process.platform === 'win32') {
        return inspectWindowsPortOwners(uniquePorts)
    }
    return inspectPosixPortOwners(uniquePorts)
}

function collectSubtree(rootPid, childrenByPid) {
    const nodes = []
    const visited = new Set()
    const queue = [rootPid]
    while (queue.length > 0) {
        const pid = queue.shift()
        if (visited.has(pid)) {
            continue
        }
        visited.add(pid)
        const children = childrenByPid.get(pid) || []
        for (const child of children) {
            nodes.push(child)
            if (!visited.has(child.pid)) {
                queue.push(child.pid)
            }
        }
    }
    return nodes
}

function isInteractiveShellOrIde(proc) {
    const name = String(proc?.name || '').trim()
    return INTERACTIVE_SHELL_OR_IDE_RE.test(name)
}

function isDevOrEmulatorProcess(proc) {
    if (!proc || isInteractiveShellOrIde(proc)) {
        return false
    }
    const text = `${proc.name || ''} ${proc.cmd || ''} ${proc.exe || ''}`
    return DEV_OR_EMULATOR_RE.test(text)
}

function isThinDevWrapper(proc, rootDir) {
    if (!proc || isInteractiveShellOrIde(proc)) {
        return false
    }
    const name = String(proc.name || '').toLowerCase()
    const cmd = String(proc.cmd || '')
    if (hasForeignRepoIndicator(cmd, rootDir)) {
        return false
    }
    const isShellWrapper = name === 'cmd.exe' || name === 'cmd' || name === 'node.exe' || name === 'node' || name === 'npm' || name === 'npm.cmd'
    if (!isShellWrapper) {
        return false
    }
    if (containsRepoPath(cmd, rootDir)) {
        return true
    }
    return THIN_WRAPPER_CMD_RE.test(cmd)
}

function isDirectCaddriveMarker(proc, rootDir) {
    if (!proc || isInteractiveShellOrIde(proc)) {
        return false
    }
    const cmd = `${proc.cmd || ''} ${proc.exe || ''}`
    if (hasForeignRepoIndicator(cmd, rootDir)) {
        return false
    }
    if (containsRepoPath(cmd, rootDir)) {
        return isDevOrEmulatorProcess(proc)
    }
    if (/(?:^|[\s"'=:\\/])(?:caddrive-dev|productboard-frontend|productboard-worker)(?:$|[\s"'\\/:])/i.test(cmd)) {
        return isDevOrEmulatorProcess(proc)
    }
    return false
}

export function classifyPortOwners(listeners, processes, rootDir = ROOT_DIR, selfPid = process.pid) {
    const procByPid = new Map()
    const childrenByPid = new Map()
    for (const proc of processes || []) {
        const pid = Number(proc.pid)
        const ppid = Number(proc.ppid || 0)
        if (!Number.isInteger(pid) || pid <= 0) {
            continue
        }
        const entry = {
            pid,
            ppid,
            name: String(proc.name || ''),
            cmd: String(proc.cmd || ''),
            exe: String(proc.exe || '')
        }
        procByPid.set(pid, entry)
        if (ppid > 0) {
            if (!childrenByPid.has(ppid)) {
                childrenByPid.set(ppid, [])
            }
            childrenByPid.get(ppid).push(entry)
        }
    }

    const selfAncestors = new Set()
    if (Number.isInteger(selfPid) && selfPid > 0) {
        let current = selfPid
        const guard = new Set()
        while (current > 0 && !guard.has(current)) {
            guard.add(current)
            selfAncestors.add(current)
            const proc = procByPid.get(current)
            if (!proc || !proc.ppid || proc.ppid === current) {
                break
            }
            current = proc.ppid
        }
    }

    const portsByPid = new Map()
    const addressesByPid = new Map()
    for (const listener of listeners || []) {
        const pid = Number(listener.pid)
        const port = Number(listener.port)
        if (!Number.isInteger(port) || port <= 0) {
            continue
        }
        if (!portsByPid.has(pid)) {
            portsByPid.set(pid, new Set())
            addressesByPid.set(pid, new Set())
        }
        portsByPid.get(pid).add(port)
        if (listener.localAddress) {
            addressesByPid.get(pid).add(String(listener.localAddress))
        }
    }

    const caddriveMap = new Map()
    const foreign = []
    const unknown = []

    for (const [pid, portSet] of portsByPid.entries()) {
        const ports = [...portSet].sort((a, b) => a - b)
        const localAddresses = [...(addressesByPid.get(pid) || [])]
        const proc = procByPid.get(pid)
        if (!proc || pid <= 0) {
            unknown.push({ pid, ports, localAddresses, reason: 'missing-process-metadata' })
            continue
        }
        if (selfAncestors.has(pid)) {
            foreign.push({ ...proc, ports, reason: 'self-or-ancestor' })
            continue
        }

        const descendants = collectSubtree(pid, childrenByPid)
        const subtree = [proc, ...descendants]
        const subtreeContainsSelf = subtree.some(node => selfAncestors.has(node.pid))
        const subtreeHasForeign = subtree.some(node => hasForeignRepoIndicator(`${node.cmd} ${node.exe}`, rootDir))
        const subtreeHasCaddrive = subtree.some(node => isDirectCaddriveMarker(node, rootDir))

        if (subtreeContainsSelf) {
            foreign.push({ ...proc, ports, reason: 'contains-self-ancestor' })
            continue
        }
        if (subtreeHasForeign) {
            foreign.push({ ...proc, ports, reason: 'foreign-checkout-or-project' })
            continue
        }
        if (!subtreeHasCaddrive || !isDevOrEmulatorProcess(proc)) {
            foreign.push({ ...proc, ports, reason: 'unrelated-process' })
            continue
        }

        caddriveMap.set(pid, {
            ...proc,
            ports,
            reason: isDirectCaddriveMarker(proc, rootDir) ? 'direct-caddrive-match' : 'caddrive-descendant-match'
        })
    }

    // Promote thin cmd.exe / npm / firebase wrappers that directly wrap CADdrive owners
    for (const pid of [...caddriveMap.keys()]) {
        let current = procByPid.get(pid)
        const visited = new Set([pid])
        while (current && current.ppid > 0 && !visited.has(current.ppid)) {
            const parentPid = current.ppid
            visited.add(parentPid)
            if (selfAncestors.has(parentPid)) {
                break
            }
            const parent = procByPid.get(parentPid)
            if (!parent || !isThinDevWrapper(parent, rootDir)) {
                break
            }
            const parentTree = [parent, ...collectSubtree(parentPid, childrenByPid)]
            if (parentTree.some(node => selfAncestors.has(node.pid))) {
                break
            }
            if (parentTree.some(node => hasForeignRepoIndicator(`${node.cmd} ${node.exe}`, rootDir))) {
                break
            }
            if (!caddriveMap.has(parentPid)) {
                caddriveMap.set(parentPid, {
                    ...parent,
                    ports: [...(portsByPid.get(parentPid) || [])].sort((a, b) => a - b),
                    reason: 'thin-caddrive-wrapper-parent'
                })
            }
            current = parent
        }
    }

    const caddrive = [...caddriveMap.values()]
    const caddrivePidSet = new Set(caddriveMap.keys())
    const rootPids = caddrive
        .filter(item => !caddrivePidSet.has(item.ppid))
        .map(item => item.pid)

    return { caddrive, foreign, unknown, rootPids }
}

function isPidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) {
        return false
    }
    try {
        process.kill(pid, 0)
        return true
    } catch (err) {
        return err?.code === 'EPERM'
    }
}

export async function killProcessTree(pid, { force = false, platform = process.platform } = {}) {
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
        return false
    }
    if (!isPidAlive(pid)) {
        return true
    }

    if (platform === 'win32') {
        const args = ['/PID', String(pid), '/T']
        if (force) {
            args.push('/F')
        }
        const res = spawnSync('taskkill', args, { windowsHide: true, stdio: 'ignore' })
        if (res.status === 0 || !isPidAlive(pid)) {
            return true
        }
        if (!force) {
            const forceRes = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
                windowsHide: true,
                stdio: 'ignore'
            })
            return forceRes.status === 0 || !isPidAlive(pid)
        }
        return false
    }

    try {
        const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid='], { timeout: 5000 })
        const children = new Map()
        for (const line of String(stdout || '').split(/\r?\n/)) {
            const m = line.trim().match(/^(\d+)\s+(\d+)$/)
            if (!m) continue
            const child = Number(m[1])
            const parent = Number(m[2])
            if (!children.has(parent)) children.set(parent, [])
            children.get(parent).push(child)
        }
        const order = []
        const seen = new Set()
        const dfs = node => {
            if (seen.has(node)) return
            seen.add(node)
            for (const c of children.get(node) || []) {
                dfs(c)
            }
            order.push(node)
        }
        dfs(pid)
        const sig = force ? 'SIGKILL' : 'SIGTERM'
        for (const target of order) {
            if (target === process.pid) continue
            try {
                process.kill(target, sig)
            } catch {
                // ignore
            }
        }
        return !isPidAlive(pid)
    } catch {
        try {
            process.kill(pid, force ? 'SIGKILL' : 'SIGTERM')
            return !isPidAlive(pid)
        } catch {
            return !isPidAlive(pid)
        }
    }
}

async function waitForPortsFree(entries, checkPortFreeFn, timeoutMs = 5000, pollMs = 200) {
    const deadline = Date.now() + timeoutMs
    let lastBusy = []
    do {
        const results = []
        for (const entry of entries) {
            const check = await checkPortFreeFn(entry.port)
            if (!check.free) {
                results.push({ ...entry, ...check })
            }
        }
        lastBusy = results
        if (results.length === 0 || Date.now() >= deadline) {
            return lastBusy
        }
        await new Promise(resolveDelay => setTimeout(resolveDelay, pollMs))
    } while (Date.now() <= deadline)
    return lastBusy
}

function formatOwnerLine(owner) {
    const portsLabel = Array.isArray(owner.ports) && owner.ports.length > 0 ? owner.ports.join(', ') : 'none'
    const cmdSnippet = owner.cmd ? ` — ${owner.cmd.slice(0, 140)}` : ''
    return `PID ${owner.pid} (${owner.name || 'unknown'}, ports: ${portsLabel})${cmdSnippet}`
}

export async function ensurePortsFreeOrClean(portEntries = LOCAL_DEV_PORT_ENTRIES, opts = {}) {
    const entries = normalizePortEntries(portEntries)
    const rootDir = opts.rootDir || ROOT_DIR
    const selfPid = opts.selfPid ?? process.pid
    const checkPortFreeFn = opts.checkPortFree || checkPortFree
    const inspectPortOwnersFn = opts.inspectPortOwners || inspectPortOwners
    const killProcessTreeFn = opts.killProcessTree || killProcessTree
    const logger = opts.logger || console
    const prefix = opts.prefix || '[ports]'
    const releaseTimeoutMs = opts.releaseTimeoutMs ?? 5000

    const initialBusy = []
    for (const entry of entries) {
        const check = await checkPortFreeFn(entry.port)
        if (!check.free) {
            initialBusy.push({ ...entry, ...check })
        }
    }

    if (initialBusy.length === 0) {
        return {
            ok: true,
            busyPorts: [],
            cleanedPids: [],
            foreignOwners: [],
            unknownOwners: []
        }
    }

    const busyPorts = initialBusy.map(item => item.port)
    const { listeners, processes } = await inspectPortOwnersFn(busyPorts)
    const classified = classifyPortOwners(listeners, processes, rootDir, selfPid)

    if (classified.foreign.length > 0 || classified.unknown.length > 0) {
        logger.error(`${prefix} Refusing to start because non-CADdrive or protected processes occupy required ports:`)
        for (const owner of classified.foreign) {
            logger.error(`  - Foreign (${owner.reason}): ${formatOwnerLine(owner)}`)
        }
        for (const owner of classified.unknown) {
            logger.error(`  - Unknown PID ${owner.pid} (ports: ${owner.ports.join(', ')})`)
        }
        if (classified.caddrive.length > 0) {
            logger.error(`${prefix} Also detected orphaned CADdrive processes, left untouched while foreign conflict exists.`)
        }
        return {
            ok: false,
            busyPorts: initialBusy,
            cleanedPids: [],
            foreignOwners: classified.foreign,
            unknownOwners: classified.unknown
        }
    }

    if (classified.caddrive.length === 0) {
        logger.error(`${prefix} Ports appear busy (${initialBusy.map(b => `${b.port}:${b.code || 'BUSY'}`).join(', ')}), but no matching listener PID could be identified.`)
        return {
            ok: false,
            busyPorts: initialBusy,
            cleanedPids: [],
            foreignOwners: [],
            unknownOwners: []
        }
    }

    logger.log(`${prefix} Cleaning orphaned CADdrive processes holding ports (${busyPorts.join(', ')})...`)
    const cleanedPids = []
    const targets = classified.rootPids.length > 0
        ? classified.rootPids
        : classified.caddrive.map(item => item.pid)

    for (const owner of classified.caddrive) {
        logger.log(`  - Stopping ${formatOwnerLine(owner)} [${owner.reason}]`)
    }

    const failedTargets = new Set()
    for (const targetPid of targets) {
        const ok = await killProcessTreeFn(targetPid, { force: true })
        cleanedPids.push(targetPid)
        if (!ok) {
            failedTargets.add(targetPid)
        }
    }

    // Ensure any leaf CADdrive processes not covered by successful root tree kills are also stopped
    for (const owner of classified.caddrive) {
        if (!cleanedPids.includes(owner.pid) && (failedTargets.size > 0 || isPidAlive(owner.pid))) {
            await killProcessTreeFn(owner.pid, { force: true })
            cleanedPids.push(owner.pid)
        }
    }

    const remainingBusy = await waitForPortsFree(initialBusy, checkPortFreeFn, releaseTimeoutMs)
    if (remainingBusy.length > 0) {
        logger.error(`${prefix} Ports still busy after cleanup: ${remainingBusy.map(b => `${b.port} (${b.service}: ${b.code || 'BUSY'})`).join(', ')}`)
        return {
            ok: false,
            busyPorts: remainingBusy,
            cleanedPids,
            foreignOwners: [],
            unknownOwners: []
        }
    }

    logger.log(`${prefix} Cleared orphaned CADdrive processes; all ${entries.length} required ports are free.`)
    return {
        ok: true,
        busyPorts: [],
        cleanedPids,
        foreignOwners: [],
        unknownOwners: []
    }
}

export async function cleanupCaddrivePortOwners(portEntries = LOCAL_DEV_PORT_ENTRIES, opts = {}) {
    const entries = normalizePortEntries(portEntries)
    const rootDir = opts.rootDir || ROOT_DIR
    const selfPid = opts.selfPid ?? process.pid
    const checkPortFreeFn = opts.checkPortFree || checkPortFree
    const inspectPortOwnersFn = opts.inspectPortOwners || inspectPortOwners
    const killProcessTreeFn = opts.killProcessTree || killProcessTree
    const logger = opts.logger || console
    const prefix = opts.prefix || '[ports]'
    const releaseTimeoutMs = opts.releaseTimeoutMs ?? 3000

    const busy = []
    for (const entry of entries) {
        const check = await checkPortFreeFn(entry.port)
        if (!check.free) {
            busy.push({ ...entry, ...check })
        }
    }
    if (busy.length === 0) {
        return { cleanedPids: [], remainingBusy: [] }
    }

    const { listeners, processes } = await inspectPortOwnersFn(busy.map(b => b.port))
    const classified = classifyPortOwners(listeners, processes, rootDir, selfPid)
    const cleanedPids = []

    const targets = classified.rootPids.length > 0
        ? classified.rootPids
        : classified.caddrive.map(item => item.pid)

    const failedTargets = new Set()
    for (const targetPid of targets) {
        const ok = await killProcessTreeFn(targetPid, { force: true })
        cleanedPids.push(targetPid)
        if (!ok) {
            failedTargets.add(targetPid)
        }
    }
    for (const owner of classified.caddrive) {
        if (!cleanedPids.includes(owner.pid) && (failedTargets.size > 0 || isPidAlive(owner.pid))) {
            await killProcessTreeFn(owner.pid, { force: true })
            cleanedPids.push(owner.pid)
        }
    }

    if (cleanedPids.length > 0) {
        logger.log(`${prefix} Post-exit cleanup stopped leftover CADdrive PIDs: ${cleanedPids.join(', ')}`)
    }

    const remainingBusy = await waitForPortsFree(busy, checkPortFreeFn, releaseTimeoutMs)
    return { cleanedPids, remainingBusy }
}

export function parsePortUtilsArgs(argv) {
    const ports = []
    let mode = 'ensure'
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--cleanup-caddrive') {
            mode = 'cleanup'
            continue
        }
        if (arg === '--ensure-ports') {
            mode = 'ensure'
            while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
                i++
                for (const token of argv[i].split(',')) {
                    const num = Number(token.trim())
                    if (Number.isInteger(num) && num > 0) {
                        ports.push(num)
                    }
                }
            }
            continue
        }
        if (arg.startsWith('--ensure-ports=')) {
            mode = 'ensure'
            for (const token of arg.slice('--ensure-ports='.length).split(',')) {
                const num = Number(token.trim())
                if (Number.isInteger(num) && num > 0) {
                    ports.push(num)
                }
            }
            continue
        }
        if (/^\d+(?:,\d+)*$/.test(arg)) {
            for (const token of arg.split(',')) {
                const num = Number(token.trim())
                if (Number.isInteger(num) && num > 0) {
                    ports.push(num)
                }
            }
        }
    }
    return {
        mode,
        ports: ports.length > 0 ? [...new Set(ports)] : LOCAL_DEV_PORTS
    }
}

async function main() {
    if (process.env.CADDRIVE_PORTS_PRECHECKED === '1') {
        return
    }
    const { mode, ports } = parsePortUtilsArgs(process.argv.slice(2))
    if (mode === 'cleanup') {
        const res = await cleanupCaddrivePortOwners(ports)
        process.exit(res.remainingBusy.length === 0 ? 0 : 1)
        return
    }
    const res = await ensurePortsFreeOrClean(ports, { prefix: '[predev]' })
    process.exit(res.ok ? 0 : 1)
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
    main().catch(err => {
        console.error('[port-utils] Unexpected error:', err)
        process.exit(1)
    })
}