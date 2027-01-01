import { storyParagraphs } from "@/story/dialogue";

export function StoryText({ text }: { text: string }) {
  const paragraphs = storyParagraphs(text);
  return (
    <div className="story-block">
      {paragraphs.map((paragraph, index) => (
        <p key={`${paragraph.kind}-${index}`} className={paragraph.kind === "dialogue" ? "story" : "narration"}>
          {paragraph.text}
        </p>
      ))}
    </div>
  );
}
