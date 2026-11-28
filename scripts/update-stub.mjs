// Compiles a harmless stand-in installer for the update checks. It records its
// arguments and exits; it installs nothing.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const STUB_SOURCE = `
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

public class CasebookUpdateStub
{
    public static void Main(string[] args)
    {
        string log = Environment.GetEnvironmentVariable("CASEBOOK_STUB_LOG");
        if (!string.IsNullOrEmpty(log))
        {
            File.WriteAllText(log,
                "args=" + string.Join(" ", args) + Environment.NewLine +
                "pid=" + Process.GetCurrentProcess().Id + Environment.NewLine);
        }
        Thread.Sleep(1500);
    }
}
`

export function buildStub(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const source = path.join(dir, 'CasebookUpdateStub.cs')
  const exe = path.join(dir, 'CasebookUpdateStub.exe')
  fs.writeFileSync(source, STUB_SOURCE)
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `Add-Type -Path '${source}' -OutputAssembly '${exe}' -OutputType ConsoleApplication`
  ], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !fs.existsSync(exe)) {
    throw new Error('could not compile the stub installer: ' + (result.stderr || result.stdout))
  }
  return exe
}
