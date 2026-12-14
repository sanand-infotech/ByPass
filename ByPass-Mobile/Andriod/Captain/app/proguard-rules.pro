# Kotlin multifile facade parts (e.g. kotlin.text.StringsKt__StringBuilderKt) extend
# package-private siblings. If R8 repackages one part out of its package, the app
# crashes at launch with IllegalAccessError. Keep their names (and so their package);
# they may still be shrunk and optimized.
-keepnames,allowoptimization class **Kt__*
