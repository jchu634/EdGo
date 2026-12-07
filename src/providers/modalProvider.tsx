import * as Linking from "expo-linking";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import {
  ConfirmDialog,
  type ConfirmDialogConfig,
} from "@/src/components/Dialog";
import ImageViewer, { type ViewedImage } from "@/src/components/ImageViewer";
import LinkOptionsDialog from "@/src/components/LinkOptionsDialog";
import SearchModal from "@/src/components/SearchModal";

export type ActiveOverlay =
  | { kind: "none" }
  | { kind: "linkMenu"; href: string }
  | { kind: "dialog"; config: ConfirmDialogConfig }
  | { kind: "search"; courseId: number }
  | { kind: "image"; image: ViewedImage };

const NO_OVERLAY: ActiveOverlay = { kind: "none" };

interface LinkTextContextValue {
  openLink: (url: string) => void;
  showMenu: (url: string) => void;
}

const LinkTextContext = createContext<LinkTextContextValue>({
  openLink: () => {},
  showMenu: () => {},
});

export function useLinkTextContext() {
  return useContext(LinkTextContext);
}

interface SearchModalContextValue {
  openSearch: (courseId: number) => void;
}

const SearchModalContext = createContext<SearchModalContextValue>({
  openSearch: () => {},
});

export function useSearchModal() {
  return useContext(SearchModalContext);
}

interface ImageViewerContextValue {
  openImage: (image: ViewedImage) => void;
}

const ImageViewerContext = createContext<ImageViewerContextValue>({
  openImage: () => {},
});

export function useImageViewer() {
  return useContext(ImageViewerContext);
}

interface DialogContextValue {
  showDialog: (config: ConfirmDialogConfig) => void;
}

const DialogContext = createContext<DialogContextValue>({
  showDialog: () => {},
});

export function useDialog() {
  return useContext(DialogContext);
}

async function openExternalUrl(url: string) {
  const trimmed = url.trim().toLowerCase();
  if (
    !trimmed.startsWith("http://") &&
    !trimmed.startsWith("https://") &&
    !trimmed.startsWith("mailto:")
  ) {
    return;
  }
  try {
    if (trimmed.startsWith("mailto:")) {
      await Linking.openURL(url);
      return;
    }
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    }
  } catch (err) {
    console.error("Failed to open URL:", err);
  }
}

export function ModalProvider({ children }: { children: React.ReactNode }) {
  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>(NO_OVERLAY);

  const closeOverlay = useCallback(() => {
    setActiveOverlay(NO_OVERLAY);
  }, []);

  const showMenu = useCallback((href: string) => {
    setActiveOverlay({ kind: "linkMenu", href });
  }, []);

  const showDialog = useCallback((config: ConfirmDialogConfig) => {
    setActiveOverlay({ kind: "dialog", config });
  }, []);

  const openSearch = useCallback((courseId: number) => {
    setActiveOverlay({ kind: "search", courseId });
  }, []);

  const openImage = useCallback((image: ViewedImage) => {
    setActiveOverlay({ kind: "image", image });
  }, []);

  const dialogContextValue = useMemo(() => ({ showDialog }), [showDialog]);
  const linkTextContextValue = useMemo(
    () => ({ openLink: openExternalUrl, showMenu }),
    [showMenu],
  );
  const searchModalContextValue = useMemo(() => ({ openSearch }), [openSearch]);
  const imageViewerContextValue = useMemo(() => ({ openImage }), [openImage]);

  const handleDialogConfirm = () => {
    if (activeOverlay.kind !== "dialog") return;
    const { config } = activeOverlay;
    setActiveOverlay(NO_OVERLAY);
    config.onConfirm?.();
  };

  const handleDialogCancel = () => {
    if (activeOverlay.kind !== "dialog") return;
    const { config } = activeOverlay;
    setActiveOverlay(NO_OVERLAY);
    if (config.onCancel) {
      config.onCancel();
    } else if (config.cancelLabel === null) {
      config.onConfirm?.();
    }
  };

  return (
    <DialogContext.Provider value={dialogContextValue}>
      <LinkTextContext.Provider value={linkTextContextValue}>
        <SearchModalContext.Provider value={searchModalContextValue}>
          <ImageViewerContext.Provider value={imageViewerContextValue}>
            {children}

            {activeOverlay.kind === "linkMenu" && (
              <LinkOptionsDialog
                key={activeOverlay.href}
                href={activeOverlay.href}
                onOpenUrl={openExternalUrl}
                onClose={closeOverlay}
              />
            )}

            {activeOverlay.kind === "dialog" && (
              <ConfirmDialog
                visible
                title={activeOverlay.config.title}
                message={activeOverlay.config.message}
                variant={activeOverlay.config.variant}
                confirmLabel={activeOverlay.config.confirmLabel}
                cancelLabel={activeOverlay.config.cancelLabel}
                dismissOnBackdropPress={
                  activeOverlay.config.dismissOnBackdropPress
                }
                onConfirm={handleDialogConfirm}
                onCancel={handleDialogCancel}
              />
            )}

            {activeOverlay.kind === "search" && (
              <SearchModal
                courseId={activeOverlay.courseId}
                onClose={closeOverlay}
              />
            )}

            {activeOverlay.kind === "image" && (
              <ImageViewer image={activeOverlay.image} onClose={closeOverlay} />
            )}
          </ImageViewerContext.Provider>
        </SearchModalContext.Provider>
      </LinkTextContext.Provider>
    </DialogContext.Provider>
  );
}
