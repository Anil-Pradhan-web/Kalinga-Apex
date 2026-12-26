import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidMain = path.join(root, 'android', 'app', 'src', 'main');
const manifestPath = path.join(androidMain, 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run `npx cap add android` first.');
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android:screenOrientation=')) {
  manifest = manifest.replace(
    /android:name="\.MainActivity"/,
    'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"'
  );
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Locked MainActivity to sensorLandscape in AndroidManifest.xml');
} else {
  console.log('MainActivity screenOrientation already configured.');
}

const colorsPath = path.join(androidMain, 'res', 'values', 'colors.xml');
if (fs.existsSync(colorsPath)) {
  let colors = fs.readFileSync(colorsPath, 'utf8');
  if (!colors.includes('colorBackgroundDark')) {
    colors = colors.replace(
      '</resources>',
      '    <color name="colorBackgroundDark">#070b14</color>\n</resources>'
    );
    fs.writeFileSync(colorsPath, colors, 'utf8');
  }
}

const iconBgPath = path.join(androidMain, 'res', 'values', 'ic_launcher_background.xml');
if (fs.existsSync(iconBgPath)) {
  const bgXml = fs.readFileSync(iconBgPath, 'utf8').replace('#FFFFFF', '#070b14');
  fs.writeFileSync(iconBgPath, bgXml, 'utf8');
  console.log('Set adaptive icon background to #070b14 in ic_launcher_background.xml');
}

const stylesPath = path.join(androidMain, 'res', 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowBackground')) {
    styles = styles.replace(
      '<style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">',
      '<style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">\n        <item name="android:windowBackground">#070b14</item>'
    );
  }
  if (!styles.includes('windowSplashScreenBackground')) {
    styles = styles.replace(
      '<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">',
      '<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">\n        <item name="android:windowBackground">#070b14</item>\n        <item name="windowSplashScreenBackground">#070b14</item>\n        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>'
    );
  }
  fs.writeFileSync(stylesPath, styles, 'utf8');
  console.log('Applied #070b14 dark window & splash background in styles.xml');
}

const iconSrcDir = path.join(root, 'resources', 'android');
const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
let copiedCount = 0;
for (const d of densities) {
  const src = path.join(iconSrcDir, `ic_launcher-${d}.png`);
  if (!fs.existsSync(src)) continue;
  const targetDir = path.join(androidMain, 'res', `mipmap-${d}`);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.copyFileSync(src, path.join(targetDir, 'ic_launcher.png'));
  fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_round.png'));
  fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_foreground.png'));
  copiedCount += 1;
}
console.log(`Copied Kalinga Apex launcher icons for ${copiedCount} Android density buckets.`);
