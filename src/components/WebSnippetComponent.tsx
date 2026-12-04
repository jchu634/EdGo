import { View } from "react-native";
import WebSnippetEditorBlock from "@/src/components/WebSnippetEditorBlock";
import { extractWebSnippetData } from "@/src/lib/edDocument";
import type { XmlElementNode } from "@/src/lib/renderXML";
import { resolveWebSnippetDefaultTab } from "@/src/lib/webSnippetSandbox";

export interface WebSnippetComponentProps {
  node: XmlElementNode;
}

export default function WebSnippetComponent({
  node,
}: WebSnippetComponentProps) {
  const data = extractWebSnippetData(node);
  const defaultTab = resolveWebSnippetDefaultTab(data.attrs?.["default-tab"]);

  return (
    <View className="my-2">
      <WebSnippetEditorBlock
        initialHtml={data.html}
        initialCss={data.css}
        initialJs={data.js}
        readOnly
        defaultTab={defaultTab}
      />
    </View>
  );
}
