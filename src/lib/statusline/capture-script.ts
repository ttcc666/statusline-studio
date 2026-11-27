import type { Cli } from '@/lib/tauri-bindings'
import { payloadSchemas } from './payload'
import { psSafeLiteral } from './powershell'

export function shellCapture(cli: Cli) {
  return `# Statusline Studio capture v1
if (-not $Diagnostic) {
    $captureBase = Join-Path $PSScriptRoot '.statusline-studio-capture'
    $current = Join-Path $captureBase 'current.json'
    if (Test-Path -LiteralPath $current) {
    $requestId = Get-Content -LiteralPath $current -Raw | ConvertFrom-Json
    if ($requestId -cnotmatch '^request-[A-Za-z0-9]+$') { throw 'Invalid capture request ID' }
    $captureRoot = Join-Path $captureBase $requestId
    $pending = Join-Path $captureRoot 'pending'
    $working = Join-Path $captureRoot 'working'
    if (Test-Path -LiteralPath $pending) {
        $claimed = $false
        try { [IO.Directory]::Move($pending, $working); $claimed = $true }
        catch [IO.IOException] { if (Test-Path -LiteralPath $pending) { throw } }
        if ($claimed) {
            try {
                $request = Get-Content -LiteralPath (Join-Path $working 'request.json') -Raw | ConvertFrom-Json
                if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -ge $request.expires) {
                    [IO.Directory]::Move($working, (Join-Path $captureRoot 'expired'))
                } else {
                    function Select-Capture($value, $schema) {
                        if ($null -eq $value) { return $null }
                        if ($schema -is [string]) {
                            if ($schema -eq 'private') { return '[redacted]' }
                            if ($schema -eq 'string' -and $value -is [string]) { return ($value -replace '[\\x00-\\x1f\\x7f-\\x9f]', ' ') }
                            if ($schema -eq 'boolean' -and $value -is [bool]) { return $value }
                            if ($schema -in @('number','percent','fraction') -and $value -is [ValueType] -and $value -isnot [bool]) { return $value }
                            throw 'Unexpected capture field type'
                        }
                        if ($schema -is [array]) {
                            if ($value -isnot [array] -or $value.Count -gt 256) { throw 'Unexpected capture array' }
                            $items = @($value | ForEach-Object { Select-Capture $_ $schema[0] })
                            return ,$items
                        }
                        $result = @{}
                        foreach ($property in $schema.PSObject.Properties) {
                            if ($null -ne $value.PSObject.Properties[$property.Name]) {
                                $result[$property.Name] = Select-Capture $value.($property.Name) $property.Value
                            }
                        }
                        return $result
                    }
                    $schema = ${psSafeLiteral(JSON.stringify(payloadSchemas[cli]))} | ConvertFrom-Json
                    $sample = Select-Capture $data $schema | ConvertTo-Json -Depth 20 -Compress
                    if ([Text.Encoding]::UTF8.GetByteCount($sample) -gt 262144) { throw 'Capture exceeds 256 KiB' }
                    [IO.File]::WriteAllText((Join-Path $working 'sample.json'), $sample, (New-Object Text.UTF8Encoding($false)))
                    $destination = if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -ge $request.expires) { 'expired' } else { 'captured' }
                    [IO.Directory]::Move($working, (Join-Path $captureRoot $destination))
                }
            } catch {
                # Cancellation wins by atomically moving the working directory.
                if (Test-Path -LiteralPath $working) {
                    [IO.File]::WriteAllText((Join-Path $working 'error.txt'), 'Capture failed; validate the provider payload and retry.')
                    [IO.Directory]::Move($working, (Join-Path $captureRoot 'failed'))
                    throw
                }
            }
        }
    }
    }
}
`
}

export const pythonCapture = `
# Statusline Studio capture v1
CAPTURE_SCHEMA = json.loads(${JSON.stringify(JSON.stringify(payloadSchemas.codex))})

def _capture(state):
    base = Path(__file__).parent / ".statusline-studio-capture"
    current = base / "current.json"
    if not current.exists():
        return
    request_id = json.loads(current.read_text(encoding="utf-8"))
    if not isinstance(request_id, str) or not request_id.startswith("request-") or not request_id[8:].isascii() or not request_id[8:].isalnum():
        raise ValueError("Invalid capture request ID")
    root = base / request_id
    pending, working = root / "pending", root / "working"
    if not pending.exists():
        return
    try:
        pending.rename(working)
    except FileNotFoundError:
        return  # Another provider claimed or cancelled this request.
    try:
        request = json.loads((working / "request.json").read_text(encoding="utf-8"))
        if time.time() >= request["expires"]:
            working.rename(root / "expired")
            return
        def select(value, schema):
            if value is None:
                return None
            if isinstance(schema, str):
                if schema == "private":
                    return "[redacted]"
                if schema == "string" and isinstance(value, str):
                    return "".join(" " if ord(char) < 32 or 127 <= ord(char) <= 159 else char for char in value)
                if schema == "boolean" and isinstance(value, bool):
                    return value
                if schema in ("number", "percent", "fraction") and type(value) in (int, float):
                    return value
                raise ValueError("Unexpected capture field type")
            if isinstance(schema, list):
                if not isinstance(value, list) or len(value) > 256:
                    raise ValueError("Unexpected capture array")
                return [select(item, schema[0]) for item in value]
            return {key: select(value[key], child) for key, child in schema.items() if key in value}
        sample = json.dumps(select(state, CAPTURE_SCHEMA), ensure_ascii=False)
        if len(sample.encode("utf-8")) > 262144:
            raise ValueError("Capture exceeds 256 KiB")
        (working / "sample.json").write_text(sample, encoding="utf-8")
        working.rename(root / ("expired" if time.time() >= request["expires"] else "captured"))
    except Exception:
        if working.exists():
            (working / "error.txt").write_text("Capture failed; validate the provider payload and retry.", encoding="utf-8")
            working.rename(root / "failed")
            raise
`
