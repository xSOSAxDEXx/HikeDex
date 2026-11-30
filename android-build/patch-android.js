// Adjusts the generated Android project: permissions, Health Connect hooks, notification text,
// minimum Android version, app version number and the HikeDex icon.
const fs = require('fs'), path = require('path');
const app = path.join(__dirname, '..', 'android', 'app');
const code = parseInt(process.env.VERSION_CODE || '1', 10);
const edit = (file, fn) => { const p = path.join(app, file); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };

// --- AndroidManifest.xml ---
edit('src/main/AndroidManifest.xml', (x) => {
  const perms = [
    'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_LOCATION',
    'android.permission.POST_NOTIFICATIONS', 'android.permission.WAKE_LOCK', 'android.permission.VIBRATE',
    'android.permission.health.READ_EXERCISE', 'android.permission.health.READ_HEART_RATE',
    'android.permission.health.READ_DISTANCE', 'android.permission.health.WRITE_DISTANCE',
    'android.permission.health.READ_STEPS', 'android.permission.health.READ_TOTAL_CALORIES_BURNED'
  ].filter((p) => !x.includes(`"${p}"`)).map((p) => `    <uses-permission android:name="${p}" />`).join('\n');
  x = x.replace('</manifest>', `${perms}\n    <queries>\n        <package android:name="com.google.android.apps.healthdata" />\n    </queries>\n</manifest>`);
  // Health Connect asks the app to explain why it wants health data (Android 13 and older)
  x = x.replace(/(<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?>)/, `$1
            <intent-filter>
                <action android:name="androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" />
            </intent-filter>`);
  // ...and on Android 14+ through this alias
  x = x.replace('</application>', `        <activity-alias
            android:name="ViewPermissionUsageActivity"
            android:exported="true"
            android:targetActivity=".MainActivity"
            android:permission="android.permission.START_VIEW_PERMISSION_USAGE">
            <intent-filter>
                <action android:name="android.intent.action.VIEW_PERMISSION_USAGE" />
                <category android:name="android.intent.category.HEALTH_PERMISSIONS" />
            </intent-filter>
        </activity-alias>
    </application>`);
  return x;
});

// --- strings.xml: background tracking notification + Health Connect privacy policy ---
edit('src/main/res/values/strings.xml', (x) => x.replace('</resources>', `    <string name="capacitor_background_geolocation_notification_channel_name">Recording &amp; location sharing</string>
    <string name="capacitor_background_geolocation_notification_color">#2f8f4e</string>
    <string name="health_connect_privacy_policy_url">https://xsosaxdexx.github.io/HikeDex/privacy.html</string>
</resources>`));

// --- version + minimum Android version ---
edit('build.gradle', (x) => x.replace(/versionCode \d+/, `versionCode ${code}`).replace(/versionName "[^"]*"/, `versionName "1.0.${code}"`));
const vars = path.join(app, '..', 'variables.gradle');
fs.writeFileSync(vars, fs.readFileSync(vars, 'utf8').replace(/minSdkVersion = \d+/, 'minSdkVersion = 26'));

// --- HikeDex icon (replace the default Capacitor icon) ---
const res = path.join(app, 'src/main/res');
fs.rmSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true, force: true });
for (const d of fs.readdirSync(res).filter((d) => d.startsWith('mipmap-'))) {
  for (const f of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
    const p = path.join(res, d, f);
    if (fs.existsSync(p)) fs.copyFileSync(path.join(__dirname, '..', 'icon-512.png'), p);
  }
}
console.log('android project patched, versionCode', code);
