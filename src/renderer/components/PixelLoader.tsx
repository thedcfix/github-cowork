import React, { useEffect, useState } from 'react';

/**
 * Handcrafted 11x11 pixel-art mascot animation for Copilot Desktop.
 * Legend: '#' = full accent (1.0), '+' = medium accent (0.58), '-' = soft shadow/glow (0.24), '.' = empty.
 * 12 frames @ 280ms (~3.36s calm loop): idle -> look right -> blink -> look left -> thinking hop -> settle.
 */
const PIXEL_FRAMES: string[][] = [
  // 0: Calm idle
  [
    '...........',
    '.....+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 1: Gentle antenna pulse
  [
    '.....-.....',
    '.....#.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 2: Look right, thought spark appears
  [
    '.......+...',
    '.....#.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..##.##.#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 3: Look right, spark drifts up-right
  [
    '........-..',
    '.....+..+..',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..##.##.#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 4: Soft blink (center)
  [
    '...........',
    '.....+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#+###+#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 5: Look left, thought spark on left
  [
    '...+.......',
    '.....#.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.##.##..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 6: Look left, spark drifts
  [
    '..-........',
    '..+..+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.##.##..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 7: Anticipation crouch before hop
  [
    '...........',
    '...........',
    '.....+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '.+#######+.',
    '..#######..',
    '..##...##..',
    '.---------.'
  ],
  // 8: Thinking hop up with arms raised & antenna glow
  [
    '...-+#+-...',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '.+#######+.',
    '..#######..',
    '..#######..',
    '...##.##...',
    '...........',
    '...-----...'
  ],
  // 9: Peak float with subtle side sparkles
  [
    '..+..#..+..',
    '....-#-....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '.+#######+.',
    '..#######..',
    '..#######..',
    '...##.##...',
    '...........',
    '...-----...'
  ],
  // 10: Landing back down
  [
    '.....-.....',
    '.....+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#.###.#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ],
  // 11: Settle & soft blink
  [
    '...........',
    '.....+.....',
    '.....#.....',
    '...#####...',
    '..#######..',
    '..#+###+#..',
    '..#######..',
    '.+#######+.',
    '..#######..',
    '...##.##...',
    '..-------..'
  ]
];

export const PixelLoader: React.FC<{ size?: number; className?: string }> = ({
  size = 22,
  className = ''
}) => {
  const [frameIdx, setFrameIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrameIdx((i) => (i + 1) % PIXEL_FRAMES.length);
    }, 280);
    return () => window.clearInterval(id);
  }, []);

  const grid = PIXEL_FRAMES[frameIdx];
  const layers: { char: string; opacity: number }[] = [
    { char: '-', opacity: 0.24 },
    { char: '+', opacity: 0.58 },
    { char: '#', opacity: 1 }
  ];

  const isFilledNeighbor = (layerChar: string, neighbor?: string): boolean => {
    if (!neighbor || neighbor === '.') return false;
    if (layerChar === '#') return neighbor === '#';
    return neighbor === layerChar || neighbor === '#';
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 11 11"
      fill="currentColor"
      shapeRendering="crispEdges"
      className={`shrink-0 text-accent ${className}`}
      aria-hidden="true"
    >
      {layers.map(({ char, opacity }) => (
        <g key={char} opacity={opacity}>
          {grid.map((row, y) =>
            row.split('').map((cell, x) => {
              if (cell !== char) return null;
              const seamRight = isFilledNeighbor(char, grid[y]?.[x + 1]);
              const seamBottom = isFilledNeighbor(char, grid[y + 1]?.[x]);
              return (
                <rect
                  key={`${x}-${y}`}
                  x={x}
                  y={y}
                  width={seamRight ? 1.08 : 1}
                  height={seamBottom ? 1.08 : 1}
                />
              );
            })
          )}
        </g>
      ))}
    </svg>
  );
};
