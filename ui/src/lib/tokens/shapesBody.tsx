/**
 * Shape geometry: Monster Body Plans.
 * Returns JSX.Element | null.
 */
import type { ReactElement } from "react";
import type { TokenShape } from "../../store/map3dStore.js";
import type { CrestProps } from "./tokenMeshFactory.js";
import { baseMatProps, rimMatProps, accentMatProps, ghostMatProps, specialMatProps } from "./materials.js";

function B(p: CrestProps) { return baseMatProps(p.color, p.selected); }
function R(p: CrestProps) { return rimMatProps(p.color, p.selected); }
function A(p: CrestProps) { return accentMatProps(p.color, p.selected); }
const PI = Math.PI;

export function renderBody(shape: TokenShape, p: CrestProps): ReactElement | null {
  const { r, h, color, selected } = p;
  const b = B(p), rm = R(p), a = A(p);

  switch (shape) {
    case "insectoid":
      return (
        <group>
          {/* Segmented thorax + abdomen */}
          <mesh position={[0, h*0.05, -r*0.3]} castShadow>
            <sphereGeometry args={[r*0.5, 8, 6]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.05, r*0.3]} castShadow>
            <sphereGeometry args={[r*0.4, 8, 6]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.2, r*0.7]} castShadow>
            <sphereGeometry args={[r*0.2, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* 6 legs */}
          {[-1, 0, 1].map(iz => [1, -1].map((sx, si) => (
            <mesh key={`${iz}_${si}`} position={[sx*r*0.55, -h*0.2, iz*r*0.3]} rotation={[0, 0, sx*0.5]} castShadow>
              <cylinderGeometry args={[r*0.03, r*0.03, h*0.35, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          )))}
          {/* Antennae */}
          {[1, -1].map((s, i) => (
            <mesh key={`ant${i}`} position={[s*r*0.1, h*0.3, r*0.8]} rotation={[-0.6, 0, s*0.3]} castShadow>
              <cylinderGeometry args={[r*0.02, r*0.015, h*0.3, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "arachnid":
      return (
        <group>
          <mesh position={[0, h*0.05, -r*0.2]} castShadow>
            <sphereGeometry args={[r*0.55, 8, 6]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.1, r*0.4]} castShadow>
            <sphereGeometry args={[r*0.3, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* 8 legs */}
          {[-1.5, -0.5, 0.5, 1.5].map(iz => [1, -1].map((sx, si) => (
            <mesh key={`${iz}_${si}`} position={[sx*r*0.6, -h*0.2, iz*r*0.25]} rotation={[0, 0, sx*0.6]} castShadow>
              <cylinderGeometry args={[r*0.025, r*0.025, h*0.4, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          )))}
          {/* Fangs */}
          {[1, -1].map((s, i) => (
            <mesh key={`f${i}`} position={[s*r*0.1, -h*0.05, r*0.6]} rotation={[0.5, 0, 0]} castShadow>
              <coneGeometry args={[r*0.04, h*0.12, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "crustacean":
      return (
        <group>
          <mesh castShadow>
            <boxGeometry args={[r*1.4, h*0.35, r*1.2]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Claws */}
          {[1, -1].map((s, i) => (
            <group key={i}>
              <mesh position={[s*r*0.9, h*0.05, r*0.5]} castShadow>
                <boxGeometry args={[r*0.3, h*0.2, r*0.15]} /><meshStandardMaterial {...rm} />
              </mesh>
              <mesh position={[s*r*0.9, h*0.12, r*0.65]} castShadow>
                <boxGeometry args={[r*0.25, h*0.08, r*0.12]} /><meshStandardMaterial {...rm} />
              </mesh>
            </group>
          ))}
          {/* Walking legs */}
          {[-0.5, 0, 0.5].map(iz => [1, -1].map((sx, si) => (
            <mesh key={`${iz}_${si}`} position={[sx*r*0.7, -h*0.22, iz*r*0.3]} rotation={[0, 0, sx*0.4]} castShadow>
              <cylinderGeometry args={[r*0.04, r*0.04, h*0.25, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          )))}
          {/* Eyes */}
          {[1, -1].map((s, i) => (
            <mesh key={`eye${i}`} position={[s*r*0.25, h*0.25, r*0.5]} castShadow>
              <sphereGeometry args={[r*0.06, 6, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "aquatic":
      return (
        <group>
          {/* Torpedo body */}
          <mesh rotation={[0, 0, PI/2]} castShadow>
            <capsuleGeometry args={[r*0.4, h*0.6, 6, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Tail fin */}
          <mesh position={[0, 0, -r*0.8]} rotation={[0, 0, 0]} castShadow>
            <boxGeometry args={[r*0.03, h*0.4, r*0.3]} /><meshStandardMaterial {...rm} />
          </mesh>
          {/* Dorsal fin */}
          <mesh position={[0, h*0.25, 0]} castShadow>
            <boxGeometry args={[r*0.03, h*0.2, r*0.4]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Side fins */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.35, -h*0.05, r*0.1]} rotation={[0, 0, s*0.5]} castShadow>
              <boxGeometry args={[r*0.4, h*0.03, r*0.2]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "amphibian":
      return (
        <group>
          <mesh castShadow>
            <sphereGeometry args={[r*0.65, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Bulging eyes */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.35, h*0.3, r*0.3]} castShadow>
              <sphereGeometry args={[r*0.15, 8, 6]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
          {/* Splayed legs */}
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.5, -h*0.25, lz*r*0.4]} rotation={[0, 0, lx*0.5]} castShadow>
              <cylinderGeometry args={[r*0.08, r*0.06, h*0.3, 5]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          {/* Wide mouth line */}
          <mesh position={[0, h*0.05, r*0.6]}>
            <boxGeometry args={[r*0.5, h*0.02, r*0.02]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "avian_humanoid":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.55, r*0.7, h*0.55, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.42, 0]} castShadow>
            <sphereGeometry args={[r*0.3, 10, 8]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Beak */}
          <mesh position={[0, h*0.4, r*0.35]} rotation={[-0.3, 0, 0]} castShadow>
            <coneGeometry args={[r*0.08, r*0.25, 4]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Wings */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.85, h*0.15, 0]} rotation={[0, 0, s*0.35]} castShadow>
              <boxGeometry args={[r*0.7, h*0.03, r*0.8]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "reptilian_humanoid":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.6, r*0.75, h*0.55, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.42, 0]} castShadow>
            <sphereGeometry args={[r*0.32, 10, 8]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Snout */}
          <mesh position={[0, h*0.38, r*0.35]} rotation={[-0.4, 0, 0]} castShadow>
            <boxGeometry args={[r*0.25, h*0.12, r*0.2]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Tail */}
          <mesh position={[0, -h*0.1, -r*0.65]} rotation={[0.4, 0, 0]} castShadow>
            <cylinderGeometry args={[r*0.08, r*0.04, r*0.7, 5]} /><meshStandardMaterial {...rm} />
          </mesh>
          {/* Scale ridge */}
          {[0, 1, 2].map(i => (
            <mesh key={i} position={[0, h*(0.15 + i*0.12), -r*0.3]} castShadow>
              <coneGeometry args={[r*0.04, h*0.08, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "worm":
      return (
        <group rotation={[PI*0.3, 0, 0]}>
          {/* Segmented body arcing upward */}
          {[0, 1, 2, 3].map(i => (
            <mesh key={i} position={[0, h*(0.12*i - 0.15), r*(0.1*i)]} castShadow>
              <sphereGeometry args={[r*(0.35 - i*0.04), 8, 6]} /><meshStandardMaterial {...b} />
            </mesh>
          ))}
          {/* Mouth ring at top */}
          <mesh position={[0, h*0.25, r*0.35]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.15, r*0.04, 5, 8]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "slug":
      return (
        <group>
          <mesh castShadow>
            <capsuleGeometry args={[r*0.4, r*0.8, 6, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Eye stalks */}
          {[1, -1].map((s, i) => (
            <group key={i}>
              <mesh position={[s*r*0.15, h*0.2, r*0.3]} rotation={[-0.5, 0, s*0.2]} castShadow>
                <cylinderGeometry args={[r*0.025, r*0.025, h*0.2, 4]} /><meshStandardMaterial {...rm} />
              </mesh>
              <mesh position={[s*r*0.2, h*0.35, r*0.4]} castShadow>
                <sphereGeometry args={[r*0.05, 6, 4]} /><meshStandardMaterial {...a} />
              </mesh>
            </group>
          ))}
          {/* Slime trail */}
          <mesh position={[0, -h*0.25, -r*0.2]} castShadow>
            <boxGeometry args={[r*0.6, h*0.02, r*0.4]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.3)} />
          </mesh>
        </group>
      );

    case "tentacled":
      return (
        <group>
          <mesh castShadow>
            <sphereGeometry args={[r*0.6, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Ring of tentacles */}
          {[0,1,2,3,4,5].map(i => {
            const ang = (i / 6) * PI * 2;
            return (
              <mesh key={i} position={[Math.cos(ang)*r*0.4, -h*0.35, Math.sin(ang)*r*0.4]} rotation={[0.3, ang, 0]} castShadow>
                <cylinderGeometry args={[r*0.06, r*0.03, h*0.45, 5]} /><meshStandardMaterial {...rm} />
              </mesh>
            );
          })}
          {/* Central eye */}
          <mesh position={[0, h*0.2, r*0.3]}>
            <sphereGeometry args={[r*0.12, 6, 5]} />
            <meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.5} />
          </mesh>
        </group>
      );

    case "multiheaded":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.7, r*0.85, h*0.45, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Three heads */}
          {[-1, 0, 1].map(i => (
            <group key={i}>
              <mesh position={[i*r*0.35, h*0.3, r*(0.15 - Math.abs(i)*0.1)]} castShadow>
                <sphereGeometry args={[r*0.22, 8, 6]} /><meshStandardMaterial {...a} />
              </mesh>
              <mesh position={[i*r*0.35, h*0.2, 0]} castShadow>
                <cylinderGeometry args={[r*0.06, r*0.08, h*0.2, 5]} /><meshStandardMaterial {...rm} />
              </mesh>
            </group>
          ))}
        </group>
      );

    case "winged":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.55, r*0.7, h*0.55, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.42, 0]} castShadow>
            <sphereGeometry args={[r*0.3, 10, 8]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Large wings */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.9, h*0.2, -r*0.1]} rotation={[0.15, 0, s*0.3]} castShadow>
              <boxGeometry args={[r*0.8, h*0.03, r*1.0]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "centaur":
      return (
        <group>
          {/* Horse body */}
          <mesh position={[0, h*0.05, -r*0.2]} castShadow>
            <boxGeometry args={[r*0.9, h*0.35, r*1.6]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Legs */}
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.3, -h*0.25, (lz*r*0.55) - r*0.2]} castShadow>
              <cylinderGeometry args={[r*0.07, r*0.07, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          {/* Humanoid torso rising from front */}
          <mesh position={[0, h*0.35, r*0.5]} castShadow>
            <cylinderGeometry args={[r*0.3, r*0.4, h*0.35, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.58, r*0.5]} castShadow>
            <sphereGeometry args={[r*0.22, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "drider":
      return (
        <group>
          {/* Spider abdomen */}
          <mesh position={[0, h*0.05, -r*0.3]} castShadow>
            <sphereGeometry args={[r*0.5, 8, 6]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Spider legs */}
          {[-1.5, -0.5, 0.5, 1.5].map(iz => [1, -1].map((sx, si) => (
            <mesh key={`${iz}_${si}`} position={[sx*r*0.6, -h*0.2, iz*r*0.2 - r*0.3]} rotation={[0, 0, sx*0.5]} castShadow>
              <cylinderGeometry args={[r*0.03, r*0.03, h*0.35, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          )))}
          {/* Dark elf torso */}
          <mesh position={[0, h*0.3, r*0.2]} castShadow>
            <cylinderGeometry args={[r*0.3, r*0.35, h*0.3, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.52, r*0.2]} castShadow>
            <sphereGeometry args={[r*0.22, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "golem":
      return (
        <group>
          {/* Blocky torso */}
          <mesh castShadow>
            <boxGeometry args={[r*1.3, h*0.5, r*1.0]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Blocky head */}
          <mesh position={[0, h*0.4, 0]} castShadow>
            <boxGeometry args={[r*0.6, h*0.25, r*0.55]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Glowing eye slit */}
          <mesh position={[0, h*0.42, r*0.28]}>
            <boxGeometry args={[r*0.4, h*0.04, r*0.02]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
          </mesh>
          {/* Thick arms */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.75, h*0.05, 0]} castShadow>
              <boxGeometry args={[r*0.25, h*0.5, r*0.25]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          {/* Rune seams */}
          <mesh position={[0, h*0.15, r*0.51]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.2, r*0.02, 4, 8]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
        </group>
      );

    case "plant_treant":
      return (
        <group>
          {/* Thick trunk */}
          <mesh castShadow>
            <cylinderGeometry args={[r*0.4, r*0.6, h*0.7, 8]} />
            <meshStandardMaterial {...specialMatProps("#5c3a1e", 0.2)} />
          </mesh>
          {/* Branch arms */}
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.6, h*0.2, 0]} rotation={[0, 0, s*0.5]} castShadow>
              <cylinderGeometry args={[r*0.08, r*0.12, h*0.45, 5]} />
              <meshStandardMaterial {...specialMatProps("#5c3a1e", 0.2)} />
            </mesh>
          ))}
          {/* Canopy (foliage) */}
          <mesh position={[0, h*0.45, 0]} castShadow>
            <sphereGeometry args={[r*0.75, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Face knot */}
          <mesh position={[0, h*0.15, r*0.38]}>
            <boxGeometry args={[r*0.3, h*0.12, r*0.05]} />
            <meshStandardMaterial {...specialMatProps("#3a2510", 0.3)} />
          </mesh>
          {/* Eyes */}
          {[1, -1].map((s, i) => (
            <mesh key={`e${i}`} position={[s*r*0.1, h*0.2, r*0.4]}>
              <sphereGeometry args={[r*0.04, 6, 4]} />
              <meshStandardMaterial color="#aaff44" emissive="#aaff44" emissiveIntensity={0.6} />
            </mesh>
          ))}
        </group>
      );

    default:
      return null;
  }
}
