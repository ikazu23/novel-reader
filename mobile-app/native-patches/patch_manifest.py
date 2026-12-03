import sys

path = sys.argv[1]

with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

permissions = [
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />',
]

for perm in permissions:
    if perm not in content:
        content = content.replace('</manifest>', '    ' + perm + '\n</manifest>')

service_block = '''
        <service
            android:name=".PlaybackService"
            android:foregroundServiceType="mediaPlayback"
            android:exported="false" />
'''

browser_block = '''
        <activity
            android:name=".KzBrowserActivity"
            android:exported="false"
            android:theme="@style/AppTheme.NoActionBar"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|uiMode"
            android:windowSoftInputMode="adjustResize" />
'''

# 大きい本・訳の記録を扱うので、使えるメモリを増やす
if 'android:largeHeap' not in content:
    content = content.replace('<application', '<application android:largeHeap="true"', 1)

if 'android:name=".KzBrowserActivity"' not in content:
    content = content.replace('</application>', browser_block + '    </application>')

if 'android:name=".PlaybackService"' not in content:
    content = content.replace('</application>', service_block + '    </application>')

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)

print("AndroidManifest.xml patched.")
