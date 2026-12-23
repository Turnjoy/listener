# Keep kotlinx.serialization generated serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class com.notifybridge.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.notifybridge.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
