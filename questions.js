// Questions par défaut. Elles sont modifiables depuis l'écran « Réglages » de l'app.
export const DEFAULT_CATEGORIES = {
  agentic: {
    label: 'Agentic AI',
    emoji: '🤖',
    questions: [
      { short: 'USP', text: "In one sentence, what does your agent do that customers can't get anywhere else? What's your unique edge?" },
      { short: 'Why not Claude Code?', text: "Why couldn't a company build the same thing in a few weeks with Claude Code or another general-purpose agent? What's hard to copy: data, integrations, workflows, distribution?" },
      { short: 'AI model', text: 'Which foundation models do you build on (Claude, GPT, Mistral, open-source)? Can customers switch models or bring their own?' },
      { short: 'Security & sovereignty', text: 'How do you handle data security and sovereignty? Where is data hosted, is it used for training, can you deploy on-premise or on an EU cloud, and which certifications do you hold (SOC 2, ISO 27001…)?' },
      { short: 'Proof & pricing', text: 'Who uses it in production today, what measurable results have they seen, and how do you price it?' },
    ],
  },
  humanoid: {
    label: 'Robotique humanoïde',
    emoji: '🦾',
    questions: [
      { short: 'Use cases', text: 'What concrete professional tasks does your robot perform today, in pilots or in production, and with which customers?' },
      { short: 'Market & first sectors', text: 'How do you see the market evolving over the next 3–5 years, and which sectors will adopt first?' },
      { short: 'Price & business model', text: "How much does the robot cost, and what's the business model: purchase, leasing or Robot-as-a-Service, maintenance, software subscription?" },
      { short: 'Data', text: 'What data does the robot collect (video, audio, maps, people)? Where is it stored and processed, who owns it, and is it used to train your models?' },
      { short: 'Real autonomy & limits', text: 'How autonomous is it really compared with teleoperated, and what are its current limits: battery life, payload, safety certification for working alongside humans?' },
    ],
  },
  other: {
    label: 'Autre innovation',
    emoji: '💡',
    questions: [
      { short: 'Problem & target', text: 'What problem do you solve, and for whom?' },
      { short: 'Differentiation', text: 'What makes you different from alternatives, including what a big tech player or an in-house team could build?' },
      { short: 'Role of AI', text: 'What role does AI play in your product, and which technologies or models do you rely on?' },
      { short: 'Customers, results, price', text: 'Who uses it today, with what measurable results, and how much does it cost?' },
      { short: 'Data & compliance', text: 'How do you handle data: storage, ownership, GDPR and AI Act compliance?' },
    ],
  },
};
