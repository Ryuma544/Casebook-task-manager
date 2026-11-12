// Run after `npx cap add android` (and after a fresh sync). Adds the manifest
// permissions Capacitor's local-notifications plugin needs for exact alarms and
// reboot rescheduling. Safe to run repeatedly.

import fs from 'node:fs'
import path from 'node:path'

const manifestPath = path.join(process.cwd(), 'android', 'app', 'src', 'main', 'AndroidManifest.xml')

if (!fs.existsSync(manifestPath)) {
  console.error('android/app/src/main/AndroidManifest.xml not found.')
  console.error('Run "npm run android:add" once, then run this again.')
  process.exit(1)
}

const PERMISSIONS = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK'
]

let xml = fs.readFileSync(manifestPath, 'utf8')
const missing = PERMISSIONS.filter((name) => !xml.includes('android:name="' + name + '"'))

if (!missing.length) {
  console.log('Android manifest already has every required permission.')
  process.exit(0)
}

const block = missing.map((name) => '    <uses-permission android:name="' + name + '" />').join('\n')
if (!xml.includes('<application')) {
  console.error('Unexpected manifest: no <application> tag found.')
  process.exit(1)
}

xml = xml.replace(/<application/, block + '\n\n    <application')
fs.writeFileSync(manifestPath, xml)
console.log('Added permissions:\n' + missing.map((name) => '  ' + name).join('\n'))
