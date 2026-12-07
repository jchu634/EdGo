import { useRouter } from "expo-router";
import type React from "react";
import { createContext, useCallback, useContext, useEffect } from "react";
import {
  registerBackgroundSyncTask,
  unregisterBackgroundSyncTask,
} from "@/src/lib/backgroundSync";
import { addNotificationResponseListener } from "@/src/lib/notifications";
import { useAuthSession } from "@/src/providers/authSessionProvider";

interface NotificationContextType {
  updateSyncSettings: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType>({
  updateSyncSettings: async () => {},
});

export function useNotificationSync() {
  return useContext(NotificationContext);
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { apiKey } = useAuthSession();

  const updateSyncSettings = useCallback(async () => {
    if (apiKey) {
      await registerBackgroundSyncTask();
    } else {
      await unregisterBackgroundSyncTask();
    }
  }, [apiKey]);

  useEffect(() => {
    if (apiKey) {
      registerBackgroundSyncTask();
    }
    return () => {
      unregisterBackgroundSyncTask();
    };
  }, [apiKey]);

  useEffect(() => {
    const subscription = addNotificationResponseListener((response) => {
      const data = response.notification.request.content.data;
      const courseId = data?.courseId;
      if (typeof courseId !== "number") return;

      if (data?.type === "submission_failed") {
        const threadNumber = data?.threadNumber;
        const draftKey = data?.draftKey;
        if (typeof threadNumber === "number" && typeof draftKey === "string") {
          router.navigate(
            `/courses/${courseId}/${threadNumber}?openDraft=${encodeURIComponent(draftKey)}`,
          );
          return;
        }
        if (typeof draftKey === "string") {
          router.navigate(
            `/courses/${courseId}?openDraft=${encodeURIComponent(draftKey)}`,
          );
          return;
        }
      }

      router.navigate(`/courses/${courseId}`);
    });
    return () => subscription.remove();
  }, [router]);

  return (
    <NotificationContext.Provider value={{ updateSyncSettings }}>
      {children}
    </NotificationContext.Provider>
  );
}
