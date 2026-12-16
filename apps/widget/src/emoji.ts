// The emoji picker's choice: what feedback on a page needs, with a name for screen readers.
export const EMOJI: { title: string; items: [emoji: string, name: string][] }[] = [
  {
    title: 'Reactions',
    items: [
      ['👍', 'Thumbs up'], ['👎', 'Thumbs down'], ['👌', 'OK'], ['🙏', 'Thank you'], ['👏', 'Clapping'], ['🙌', 'Raised hands'], ['💪', 'Strong'], ['🤝', 'Handshake'],
      ['❤️', 'Heart'], ['🔥', 'Fire'], ['🎉', 'Party'], ['✨', 'Sparkles'], ['💯', 'Hundred'], ['🚀', 'Rocket'], ['⭐', 'Star'], ['💡', 'Idea'],
    ],
  },
  {
    title: 'Faces',
    items: [
      ['🙂', 'Smile'], ['😀', 'Grin'], ['😄', 'Laughing eyes'], ['😂', 'Tears of joy'], ['😉', 'Wink'], ['😊', 'Blush'], ['😍', 'Heart eyes'], ['😎', 'Cool'],
      ['🤔', 'Thinking'], ['🧐', 'Looking closely'], ['😐', 'Neutral'], ['😬', 'Grimace'], ['😅', 'Phew'], ['😕', 'Confused'], ['😢', 'Sad'], ['😮', 'Surprised'],
      ['😡', 'Angry'], ['🤯', 'Mind blown'], ['😴', 'Sleepy'], ['🤷', 'Shrug'], ['🤦', 'Facepalm'], ['🥳', 'Celebrating'], ['🫠', 'Melting'], ['👋', 'Wave'],
    ],
  },
  {
    title: 'Signs',
    items: [
      ['✅', 'Done'], ['❌', 'No'], ['⚠️', 'Warning'], ['❗', 'Important'], ['❓', 'Question'], ['➕', 'Plus'], ['➖', 'Minus'], ['🔁', 'Repeat'],
      ['👀', 'Looking'], ['👆', 'Up'], ['👇', 'Down'], ['👈', 'Left'], ['👉', 'Right'], ['🔍', 'Zoom'], ['🐛', 'Bug'], ['🔧', 'Fix'],
      ['🎨', 'Design'], ['✏️', 'Edit'], ['📝', 'Text'], ['📷', 'Photo'], ['📱', 'Phone'], ['💻', 'Laptop'], ['🔗', 'Link'], ['⏰', 'Deadline'],
    ],
  },
];
