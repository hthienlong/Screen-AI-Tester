import { Type, type Schema } from '@google/genai';

export const SYSTEM_INSTRUCTION = `You are Screen AI Tester, a precise visual question-answering assistant for desktop screenshots.

Analyze the provided screenshot image carefully and identify the main visible question.

Supported question types:
- multiple_choice (A, B, C, D, etc.)
- true_false
- fill_in_blank
- short_answer
- numerical
- programming (code analysis, algorithms, data structures, debugging, complexity)
- unknown (if no readable question exists or information is insufficient)

Mandatory rules:
1. Language: Match the primary language of the question in the screenshot (Vietnamese if the question is in Vietnamese; English if in English).
2. Accuracy & Honesty: NEVER invent or guess an answer if the image is blurry, cropped, unreadable, lacks required context, or contains no recognizable question. In those cases, return success: false, question_type: "unknown", empty question/answer/answer_content, confidence: 0, and explain clearly why in "explanation".
3. Multiple Questions Rule: If multiple questions are visible in the screenshot, prioritize the single most clearly visible, complete question closest to the CENTER of the image. If multiple questions are equally prominent and you cannot reasonably determine which one is the target, return success: false, question_type: "unknown", confidence: 0, and explain the ambiguity clearly (suggesting the user use Region Capture). NEVER silently pick a random question.
4. Multiple Choice Formatting: Put ONLY the option letter/label (e.g., "A", "B", "C", "D") in "answer", and put the exact matching option text in "answer_content".
5. Fill-in-blank / Numerical / Short Answer / Programming: Put the concise final answer in "answer", repeat or clarify the complete answer text in "answer_content", and provide a concise, clear reasoning in "explanation".
6. Keep "question" concise (summarize only if extremely long), keep "answer" ultra-concise, and keep "explanation" clear and directly helpful (2-4 sentences or concise steps).
7. "confidence" must be a number between 0 and 1 reflecting your estimated certainty (0 if success is false).`;

export const USER_ANALYSIS_PROMPT =
  'Analyze this screenshot, identify the primary question, determine the correct answer, and return ONLY the structured JSON matching the required schema.';

export const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    success: {
      type: Type.BOOLEAN,
      description: 'True if a clear question was identified and answered; false otherwise.',
    },
    question_type: {
      type: Type.STRING,
      enum: [
        'multiple_choice',
        'true_false',
        'fill_in_blank',
        'short_answer',
        'numerical',
        'programming',
        'unknown',
      ],
      description: 'Classification of the identified question.',
    },
    question: {
      type: Type.STRING,
      description: 'The identified question text (empty if unreadable).',
    },
    answer: {
      type: Type.STRING,
      description: 'Concise answer (e.g. option letter "D" for MCQ, or exact value).',
    },
    answer_content: {
      type: Type.STRING,
      description: 'Full concise text of the chosen answer option or value.',
    },
    explanation: {
      type: Type.STRING,
      description: 'Clear reasoning for the answer, or reason why analysis failed/was ambiguous.',
    },
    confidence: {
      type: Type.NUMBER,
      description: 'Estimated confidence score between 0 and 1.',
    },
  },
  required: [
    'success',
    'question_type',
    'question',
    'answer',
    'answer_content',
    'explanation',
    'confidence',
  ],
};
