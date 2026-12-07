import { View } from "react-native";
import WebSnippetViewer from "@/src/components/WebSnippetViewer";
import {
  extractWebSnippetData,
  type XmlElementNode,
} from "@/src/lib/document/xmlAst";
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
      <WebSnippetViewer
        html={data.html}
        css={data.css}
        js={data.js}
        defaultTab={defaultTab}
      />
    </View>
  );
}
