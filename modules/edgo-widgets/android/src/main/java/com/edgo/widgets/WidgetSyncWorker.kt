package com.edgo.widgets

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Fallback WorkManager worker enqueued when a BroadcastReceiver fast-path sync
 * encounters an offline device or exceeds its 8s broadcast budget.
 */
class WidgetSyncWorker(
  appContext: Context,
  workerParams: WorkerParameters,
) : CoroutineWorker(appContext, workerParams) {

  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val force = inputData.getBoolean(KEY_FORCE, false)
    val outcome = WidgetBackgroundSyncEngine.sync(
      context = applicationContext,
      force = force,
      isBroadcastFastPath = false,
    )
    if (outcome.needsRetry && runAttemptCount < 2) {
      Result.retry()
    } else {
      Result.success()
    }
  }

  companion object {
    private const val UNIQUE_WORK_NAME = "edgo_widget_sync_fallback"
    private const val KEY_FORCE = "force"

    fun enqueueFallback(context: Context, force: Boolean) {
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

      val input = Data.Builder()
        .putBoolean(KEY_FORCE, force)
        .build()

      val request = OneTimeWorkRequestBuilder<WidgetSyncWorker>()
        .setConstraints(constraints)
        .setInputData(input)
        .build()

      WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
        UNIQUE_WORK_NAME,
        if (force) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
        request,
      )
    }

    fun cancelFallback(context: Context) {
      WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_WORK_NAME)
    }
  }
}
