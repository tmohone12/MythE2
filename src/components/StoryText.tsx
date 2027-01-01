import { storyParagraphs } from "@/story/dialogue";
import { parseStoryMarkup, type MarkupNode } from "@/story/markup";

function Markup({ nodes }: { nodes: MarkupNode[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        if (node.type === "text") return <span key={index}>{node.text}</span>;
        if (node.type === "em") {
          return (
            <em key={index}>
              <Markup nodes={node.children} />
            </em>
          );
        }
        return (
          <strong key={index}>
            <Markup nodes={node.children} />
          </strong>
        );
      })}
    </>
  );
}

export function StoryText({ text }: { text: string }) {
  const paragraphs = storyParagraphs(text);
  return (
    <div className="story-block">
      {paragraphs.map((paragraph, index) => (
        <p key={`p-${index}`} className="story-paragraph">
          {paragraph.segments.map((segment, segmentIndex) => (
            <span
              key={`${segment.kind}-${segmentIndex}`}
              className={segment.kind === "dialogue" ? "story" : "narration"}
            >
              <Markup nodes={parseStoryMarkup(segment.text)} />
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}
