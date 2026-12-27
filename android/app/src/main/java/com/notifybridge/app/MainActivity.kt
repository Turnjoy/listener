package com.notifybridge.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.Lifecycle
import com.notifybridge.app.apps.AppRegistry
import com.notifybridge.app.data.Prefs
import com.notifybridge.app.data.SupabaseClient
import com.notifybridge.app.data.SupabaseException
import com.notifybridge.app.db.AppDatabase
import com.notifybridge.app.sync.SyncWorker
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private lateinit var supabase: SupabaseClient

    private val db by lazy {
        androidx.room.Room.databaseBuilder(
            this, AppDatabase::class.java, "notifybridge.db"
        ).addMigrations(*AppDatabase.ALL_MIGRATIONS).build()
    }

    // login views
    private lateinit var screenLogin: View
    private lateinit var screenHome: View
    private lateinit var screenSettings: View
    private lateinit var etEmail: EditText
    private lateinit var etPassword: EditText
    private lateinit var tvLoginError: TextView
    private lateinit var loginProgress: ProgressBar

    // home views
    private lateinit var tvSlot: TextView
    private lateinit var tvDeviceName: TextView
    private lateinit var tvWaNumber: TextView
    private lateinit var tvListenerStatus: TextView
    private lateinit var tvAccessibilityStatus: TextView
    private lateinit var tvCollectionStatus: TextView
    private lateinit var tvPending: TextView
    private lateinit var tvLastSync: TextView
    private lateinit var tvLastNotif: TextView
    private lateinit var tvHomeError: TextView
    private lateinit var homeProgress: ProgressBar
    private lateinit var btnEnableAccess: Button
    private lateinit var btnEnableAccessibility: Button
    private lateinit var btnBattery: Button
    private lateinit var btnToggleCollection: Button

    // settings views
    private lateinit var etDisplayName: EditText
    private lateinit var etWhatsappNumber: EditText
    private lateinit var tvSettingsError: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = Prefs(this)
        supabase = SupabaseClient(prefs)
        bindViews()
        wireButtons()
        observePending()
        route()
        handleDeepLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLink(intent)
    }

    /** notifybridge://settings (or any notifybridge:// URI) reopens the app
     *  while the launcher icon is hidden. */
    private fun handleDeepLink(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "notifybridge") return
        if (!prefs.isLoggedIn) return
        if (uri.host == "settings") showSettings() else showHome()
    }

    override fun onResume() {
        super.onResume()
        if (prefs.isLoggedIn && prefs.deviceId != null) refreshHome()
    }

    // ------------------------------------------------------------ view setup

    private fun bindViews() {
        screenLogin = findViewById(R.id.screenLogin)
        screenHome = findViewById(R.id.screenHome)
        screenSettings = findViewById(R.id.screenSettings)

        etEmail = findViewById(R.id.etEmail)
        etPassword = findViewById(R.id.etPassword)
        tvLoginError = findViewById(R.id.tvLoginError)
        loginProgress = findViewById(R.id.loginProgress)

        tvSlot = findViewById(R.id.tvSlot)
        tvDeviceName = findViewById(R.id.tvDeviceName)
        tvWaNumber = findViewById(R.id.tvWaNumber)
        tvListenerStatus = findViewById(R.id.tvListenerStatus)
        tvAccessibilityStatus = findViewById(R.id.tvAccessibilityStatus)
        tvCollectionStatus = findViewById(R.id.tvCollectionStatus)
        tvPending = findViewById(R.id.tvPending)
        tvLastSync = findViewById(R.id.tvLastSync)
        tvLastNotif = findViewById(R.id.tvLastNotif)
        tvHomeError = findViewById(R.id.tvHomeError)
        homeProgress = findViewById(R.id.homeProgress)
        btnEnableAccess = findViewById(R.id.btnEnableAccess)
        btnEnableAccessibility = findViewById(R.id.btnEnableAccessibility)
        btnBattery = findViewById(R.id.btnBattery)
        btnToggleCollection = findViewById(R.id.btnToggleCollection)

        etDisplayName = findViewById(R.id.etDisplayName)
        etWhatsappNumber = findViewById(R.id.etWhatsappNumber)
        tvSettingsError = findViewById(R.id.tvSettingsError)
    }

    private fun wireButtons() {
        findViewById<Button>(R.id.btnSignIn).setOnClickListener { authenticate(signup = false) }
        findViewById<Button>(R.id.btnSignUp).setOnClickListener { authenticate(signup = true) }

        btnEnableAccess.setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
        btnEnableAccessibility.setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        btnBattery.setOnClickListener {
            val pm = getSystemService(PowerManager::class.java)
            if (pm?.isIgnoringBatteryOptimizations(packageName) == true) {
                Toast.makeText(this, "Battery optimization already disabled", Toast.LENGTH_SHORT).show()
            } else {
                startActivity(
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:$packageName")
                    )
                )
            }
        }
        btnToggleCollection.setOnClickListener {
            prefs.collectionEnabled = !prefs.collectionEnabled
            refreshHome()
        }
        findViewById<Button>(R.id.btnEditProfile).setOnClickListener { showSettings() }
        findViewById<Button>(R.id.btnSyncNow).setOnClickListener {
            SyncWorker.enqueueNow(this)
            Toast.makeText(this, "Sync scheduled", Toast.LENGTH_SHORT).show()
        }
        findViewById<Button>(R.id.btnSignOut).setOnClickListener {
            supabase.signOut()
            route()
        }

        findViewById<Button>(R.id.btnSaveProfile).setOnClickListener { saveProfile() }
        findViewById<Button>(R.id.btnRemoveDevice).setOnClickListener { removeDevice() }
        findViewById<Button>(R.id.btnEnableA11y).setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        findViewById<Button>(R.id.btnHideIcon).setOnClickListener { toggleAppIcon() }
        findViewById<Button>(R.id.btnBack).setOnClickListener {
            screenSettings.visibility = View.GONE
            screenHome.visibility = View.VISIBLE
        }
    }

    private fun observePending() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                db.pendingNotificationDao().pendingCount().collect { count ->
                    if (::tvPending.isInitialized) {
                        tvPending.text = "Queued for upload: $count"
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------ navigation

    private fun route() {
        when {
            !prefs.isLoggedIn -> showLogin()
            prefs.deviceId == null -> {
                showHome()
                registerDevice()
            }
            else -> showHome()
        }
    }

    private fun showLogin() {
        screenSettings.visibility = View.GONE
        screenHome.visibility = View.GONE
        screenLogin.visibility = View.VISIBLE
    }

    private fun showHome() {
        screenLogin.visibility = View.GONE
        screenSettings.visibility = View.GONE
        screenHome.visibility = View.VISIBLE
        refreshHome()
    }

    private fun showSettings() {
        screenLogin.visibility = View.GONE
        screenHome.visibility = View.GONE
        screenSettings.visibility = View.VISIBLE
        etDisplayName.setText(prefs.displayName)
        etWhatsappNumber.setText(prefs.whatsappNumber)
        tvSettingsError.visibility = View.GONE
        findViewById<Button>(R.id.btnHideIcon).text =
            if (isLauncherVisible()) "Hide app icon" else "Show app icon"
        findViewById<TextView>(R.id.tvA11yStatus).text = buildString {
            append(
                if (isAccessibilityEnabled()) {
                    "Reply capture: ON — your sent messages appear in chats"
                } else {
                    "Reply capture: OFF — enable Accessibility to mirror your replies"
                }
            )
            prefs.lastA11yDebug?.let { append("\nLast capture check: ").append(it) }
        }
        populateAppList()
    }

    /** Lists installed supported apps with per-app monitoring toggles. */
    private fun populateAppList() {
        val container = findViewById<LinearLayout>(R.id.appListContainer)
        container.removeAllViews()
        val pm = packageManager
        for (app in AppRegistry.APPS) {
            val installed = runCatching {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(app.packageName, 0)
                true
            }.getOrDefault(false)
            if (!installed) continue
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
                setPadding(0, 10, 0, 10)
            }
            val cb = CheckBox(this).apply {
                isChecked = prefs.isAppEnabled(app.packageName)
                setOnCheckedChangeListener { _, checked ->
                    val disabled = prefs.disabledApps.toMutableSet()
                    if (checked) disabled.remove(app.packageName) else disabled.add(app.packageName)
                    prefs.disabledApps = disabled
                }
            }
            val label = TextView(this).apply {
                text = "${app.name}  ·  ${app.storeCategory}"
                textSize = 14f
                setTextColor(0xFFE8E8E8.toInt())
            }
            row.addView(cb)
            row.addView(label)
            container.addView(row)
        }
    }

    private fun isAccessibilityEnabled(): Boolean {
        val enabled = Settings.Secure.getString(
            contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        return enabled.contains("$packageName/") || enabled.contains(packageName)
    }

    // --------------------------------------------------------------- actions

    private fun authenticate(signup: Boolean) {
        val email = etEmail.text.toString().trim()
        val password = etPassword.text.toString()
        if (email.isEmpty() || password.length < 6) {
            tvLoginError.text = "Enter a valid email and a password of at least 6 characters."
            tvLoginError.visibility = View.VISIBLE
            return
        }
        tvLoginError.visibility = View.GONE
        loginProgress.visibility = View.VISIBLE
        lifecycleScope.launch {
            try {
                if (signup) {
                    supabase.signUp(email, password)
                    // If email confirmation is required there is no session yet.
                    if (!prefs.isLoggedIn) {
                        tvLoginError.text =
                            "Account created. Check your email to confirm, then sign in."
                        tvLoginError.visibility = View.VISIBLE
                        return@launch
                    }
                } else {
                    supabase.signIn(email, password)
                }
                route()
            } catch (e: SupabaseException) {
                tvLoginError.text = e.message ?: "Authentication failed"
                tvLoginError.visibility = View.VISIBLE
            } catch (e: Exception) {
                tvLoginError.text = "Network error: ${e.message}"
                tvLoginError.visibility = View.VISIBLE
            } finally {
                loginProgress.visibility = View.GONE
            }
        }
    }

    private fun registerDevice() {
        homeProgress.visibility = View.VISIBLE
        tvHomeError.visibility = View.GONE
        lifecycleScope.launch {
            try {
                val device = supabase.registerDevice()
                prefs.deviceId = device.id
                prefs.slotNumber = device.slot_number
                prefs.displayName = device.display_name
                prefs.whatsappNumber = device.whatsapp_number
                refreshHome()
            } catch (e: SupabaseException) {
                tvHomeError.text = e.message
                tvHomeError.visibility = View.VISIBLE
            } catch (e: Exception) {
                tvHomeError.text = "Registration failed: ${e.message}"
                tvHomeError.visibility = View.VISIBLE
            } finally {
                homeProgress.visibility = View.GONE
            }
        }
    }

    private fun saveProfile() {
        val name = etDisplayName.text.toString().trim()
        val number = etWhatsappNumber.text.toString().trim()
        lifecycleScope.launch {
            try {
                supabase.updateDeviceProfile(name, number)
                showHome()
                Toast.makeText(this@MainActivity, "Saved", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                tvSettingsError.text = "Save failed: ${e.message}"
                tvSettingsError.visibility = View.VISIBLE
            }
        }
    }

    private fun removeDevice() {
        lifecycleScope.launch {
            try {
                supabase.removeDevice()
                supabase.signOut()
                route()
            } catch (e: Exception) {
                tvSettingsError.text = "Remove failed: ${e.message}"
                tvSettingsError.visibility = View.VISIBLE
            }
        }
    }

    // ---------------------------------------------------------------- status

    private fun refreshHome() {
        val slot = prefs.slotNumber
        tvSlot.text = if (slot in 1..3) "Phone $slot" else "Not registered"
        tvDeviceName.text = prefs.displayName.ifBlank { "—" }
        tvWaNumber.text = if (prefs.whatsappNumber.isBlank()) {
            "WhatsApp: not set"
        } else {
            "WhatsApp: ${prefs.whatsappNumber}"
        }

        val listenerOn = isNotificationListenerEnabled()
        tvListenerStatus.text = "Notification access: ${if (listenerOn) "ON" else "OFF — tap below to enable"}"
        btnEnableAccess.visibility = if (listenerOn) View.GONE else View.VISIBLE

        val a11yOn = isAccessibilityServiceEnabled()
        tvAccessibilityStatus.text = "Accessibility service (replies): ${if (a11yOn) "ON" else "OFF — tap below to enable"}"
        btnEnableAccessibility.visibility = if (a11yOn) View.GONE else View.VISIBLE

        tvCollectionStatus.text =
            "Collection: ${if (prefs.collectionEnabled) "ON" else "PAUSED"}"
        btnToggleCollection.text =
            if (prefs.collectionEnabled) "Pause collection" else "Resume collection"

        tvLastSync.text = "Last sync: ${formatTime(prefs.lastSyncAt)}"
        tvLastNotif.text = "Last notification: ${formatTime(prefs.lastNotificationAt)}"

        prefs.lastError?.let {
            tvHomeError.text = "Last error: $it"
            tvHomeError.visibility = View.VISIBLE
        } ?: run { tvHomeError.visibility = View.GONE }

        maybeAutoHide()
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        val expectedComponentName = android.content.ComponentName(this, com.notifybridge.app.listener.WhatsAppAccessibilityService::class.java)
        val enabledServices = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val splitter = android.text.TextUtils.SimpleStringSplitter(':')
        splitter.setString(enabledServices)
        while (splitter.hasNext()) {
            val componentName = android.content.ComponentName.unflattenFromString(splitter.next())
            if (componentName != null && componentName == expectedComponentName) {
                return true
            }
        }
        return false
    }

    // ------------------------------------------------------------ stealth

    private fun launcherAlias() =
        android.content.ComponentName(this, "com.notifybridge.app.LauncherAlias")

    private fun isLauncherVisible(): Boolean {
        val state = packageManager.getComponentEnabledSetting(launcherAlias())
        return state == android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
            state == android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
    }

    private fun toggleAppIcon() {
        if (isLauncherVisible()) hideAppIcon() else showAppIcon()
    }

    private fun hideAppIcon() {
        packageManager.setComponentEnabledSetting(
            launcherAlias(),
            android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            android.content.pm.PackageManager.DONT_KILL_APP
        )
        Toast.makeText(
            this,
            "App icon hidden. Reopen anytime via the dashboard's Open app link.",
            Toast.LENGTH_LONG
        ).show()
        findViewById<Button>(R.id.btnHideIcon).text = "Show app icon"
    }

    private fun showAppIcon() {
        packageManager.setComponentEnabledSetting(
            launcherAlias(),
            android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
            android.content.pm.PackageManager.DONT_KILL_APP
        )
        Toast.makeText(this, "App icon restored", Toast.LENGTH_SHORT).show()
        findViewById<Button>(R.id.btnHideIcon).text = "Hide app icon"
    }

    /** Hide the launcher icon automatically once setup is complete:
     *  signed in, device registered, and notification access granted. */
    private fun maybeAutoHide() {
        if (isLauncherVisible() &&
            prefs.isLoggedIn &&
            prefs.deviceId != null &&
            isNotificationListenerEnabled()
        ) {
            hideAppIcon()
        }
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val flat = Settings.Secure.getString(
            contentResolver, "enabled_notification_listeners"
        ) ?: return false
        return flat.contains(packageName)
    }

    private fun formatTime(epochMs: Long): String {
        if (epochMs == 0L) return "never"
        val fmt = SimpleDateFormat("MMM d, h:mm a", Locale.getDefault())
        return fmt.format(Date(epochMs))
    }
}
