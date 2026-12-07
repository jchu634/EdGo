import type { MarkdownStyle } from "react-native-enriched-markdown";
import type { EditorAction, EditorModalState } from "@/src/lib/editorReducer";
import { LanguagePickerDialog } from "./LanguagePickerDialog";
import { LinkDialog } from "./LinkDialog";
import { MathDialog } from "./MathDialog";
import { VideoDialog } from "./VideoDialog";

export interface EditorActiveDialogProps {
  activeModal: EditorModalState | null;
  isDark: boolean;
  mutedColor: string;
  markdownStyle: MarkdownStyle;
  dispatch: (action: EditorAction) => void;
  onSaveLink: () => void;
}

export function EditorActiveDialog({
  activeModal,
  isDark,
  mutedColor,
  markdownStyle,
  dispatch,
  onSaveLink,
}: EditorActiveDialogProps) {
  if (!activeModal) return null;

  switch (activeModal.kind) {
    case "link":
      return (
        <LinkDialog
          modal={activeModal}
          mutedColor={mutedColor}
          onChangeText={(text) =>
            dispatch({
              type: "UPDATE_LINK_MODAL",
              patch: { text, error: null },
            })
          }
          onChangeHref={(href) =>
            dispatch({
              type: "UPDATE_LINK_MODAL",
              patch: { href, error: null },
            })
          }
          onSave={onSaveLink}
          onClose={() => dispatch({ type: "CLOSE_MODAL" })}
        />
      );

    case "video":
      return (
        <VideoDialog
          modal={activeModal}
          mutedColor={mutedColor}
          onChangeSrc={(src) =>
            dispatch({
              type: "UPDATE_VIDEO_MODAL",
              patch: { src, error: null },
            })
          }
          onSave={() => dispatch({ type: "SAVE_VIDEO" })}
          onClose={() => dispatch({ type: "CLOSE_MODAL" })}
        />
      );

    case "math":
      return (
        <MathDialog
          modal={activeModal}
          mutedColor={mutedColor}
          markdownStyle={markdownStyle}
          onChangeLatex={(latex) =>
            dispatch({ type: "UPDATE_MATH_MODAL", patch: { latex } })
          }
          onSave={() => dispatch({ type: "SAVE_MATH" })}
          onClose={() => dispatch({ type: "CLOSE_MODAL" })}
        />
      );

    case "language":
      return (
        <LanguagePickerDialog
          modal={activeModal}
          isDark={isDark}
          mutedColor={mutedColor}
          onChangeQuery={(query) =>
            dispatch({ type: "UPDATE_LANG_MODAL", patch: { query } })
          }
          onSelectLanguage={(blockId, langCode) =>
            dispatch({ type: "SELECT_LANGUAGE", blockId, langCode })
          }
          onClose={() => dispatch({ type: "CLOSE_MODAL" })}
        />
      );
  }
}
