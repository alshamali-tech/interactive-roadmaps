/**
 * Metadata extraction from model responses (interview / challenge modes).
 *
 * Lives in the engine layer, not the SocraticChat component file: a component
 * module must export only components for React Fast Refresh to work, and this is
 * pure parsing logic with no React dependency. SocraticChat and its tests import
 * it from here.
 */
import type { ChatMode } from '@/engine/chatPersona';
import type { MessageMetadata } from '@/engine/chatHistory';

/**
 * Parse metadata from AI response content.
 * Extracts JSON from markdown code blocks and validates structure based on mode.
 */
export const parseMetadataFromContent = (
  content: string,
  mode: ChatMode
): MessageMetadata | undefined => {
  if (mode === 'tutor') return undefined;

  // Try to extract JSON from markdown code blocks
  const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1].trim());

      // Check for final evaluation (interview mode)
      if (mode === 'interview' && typeof parsed.overallScore === 'number' && parsed.hiringRecommendation) {
        return {
          isFinalEvaluation: true,
          overallScore: parsed.overallScore,
          strongestAreas: parsed.strongestAreas || [],
          areasForImprovement: parsed.areasForImprovement || [],
          recommendedTopics: parsed.recommendedTopics || [],
          hiringRecommendation: parsed.hiringRecommendation,
          justification: parsed.justification || '',
        };
      }

      // Validate structure based on mode
      if (mode === 'interview' && typeof parsed.score === 'number') {
        return {
          score: parsed.score,
          feedback: {
            strengths: parsed.strengths?.join?.('. ') || parsed.feedback?.strengths,
            improvements: parsed.gaps?.join?.('. ') || parsed.feedback?.improvements,
            correct: parsed.feedback?.correct,
            followUp: parsed.followUp,
          },
        };
      }
      if (mode === 'challenge' && typeof parsed.correct === 'boolean' && parsed.explanation) {
        return {
          correct: parsed.correct,
          explanation: parsed.explanation,
        };
      }
    } catch {
      // JSON parsing failed, no metadata
    }
  }
  return undefined;
};
