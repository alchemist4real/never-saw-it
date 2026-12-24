/**
 * Each punch owns a pitch, everywhere in the game: his certainty, The Count, the replay.
 * Low punch, low note. Together they are A minor pentatonic, so no two of them ever quarrel.
 */
export const NOTE = [440, 523.25, 659.26, 783.99, 293.66] as const;
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
