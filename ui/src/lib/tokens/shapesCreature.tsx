/**
 * Shape geometry: D&D Creature Types (Bestiary).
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

export function renderCreature(shape: TokenShape, p: CrestProps): ReactElement | null {
  const { r, h, color, selected } = p;
  const b = B(p), rm = R(p), a = A(p);

  switch (shape) {
    case "aberration":
      return (
        <group>
          <mesh castShadow><sphereGeometry args={[r*0.7, 12, 10]} /><meshStandardMaterial {...b} /></mesh>
          {[0,1,2,3,4].map(i => {
            const ang = (i / 5) * PI * 2;
            return (
              <mesh key={i} position={[Math.cos(ang)*r*0.5, -h*0.3, Math.sin(ang)*r*0.5]} rotation={[0.4, ang, 0]} castShadow>
                <cylinderGeometry args={[r*0.05, r*0.1, h*0.5, 5]} /><meshStandardMaterial {...rm} />
              </mesh>
            );
          })}
          <mesh position={[0, h*0.4, 0]} castShadow>
            <sphereGeometry args={[r*0.2, 8, 6]} />
            <meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.7} />
          </mesh>
          <mesh position={[r*0.15, h*0.35, r*0.1]}>
            <sphereGeometry args={[r*0.06, 6, 4]} />
            <meshStandardMaterial color="#222" emissive="#000" emissiveIntensity={0} />
          </mesh>
        </group>
      );

    case "beast":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <boxGeometry args={[r*1.2, h*0.45, r*1.8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.4, -h*0.25, lz*r*0.6]} castShadow>
              <cylinderGeometry args={[r*0.12, r*0.12, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.25, r*0.95]} castShadow>
            <sphereGeometry args={[r*0.3, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          <mesh position={[0, h*0.28, r*1.15]} castShadow>
            <coneGeometry args={[r*0.1, r*0.2, 4]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "celestial":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.5, r*0.7, h*0.65, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.45, 0]} castShadow><sphereGeometry args={[r*0.3, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
          <mesh position={[0, h*0.65, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.35, r*0.03, 6, 16]} />
            <meshStandardMaterial {...specialMatProps("#fbbf24", 0.7)} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.8, h*0.25, 0]} rotation={[0, 0, s*0.4]} castShadow>
              <boxGeometry args={[r*0.7, h*0.03, r*0.9]} />
              <meshStandardMaterial {...specialMatProps("#fef3c7", 0.4)} />
            </mesh>
          ))}
        </group>
      );

    case "construct":
      return (
        <group>
          <mesh castShadow><boxGeometry args={[r*1.2, h*0.5, r*0.9]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.38, 0]} castShadow>
            <boxGeometry args={[r*0.8, h*0.28, r*0.7]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.2, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.5, r*0.06, 6, 8]} /><meshStandardMaterial {...rm} />
          </mesh>
          {[0,1,2,3].map(i => {
            const ang = (i / 4) * PI * 2 + PI / 4;
            return (
              <mesh key={i} position={[Math.cos(ang)*r*0.45, h*0.2, Math.sin(ang)*r*0.35]}>
                <sphereGeometry args={[r*0.06, 6, 4]} /><meshStandardMaterial {...rm} />
              </mesh>
            );
          })}
        </group>
      );

    case "dragon":
      return (
        <group>
          <mesh position={[0, h*0.05, 0]} castShadow>
            <boxGeometry args={[r*1.0, h*0.4, r*1.4]} /><meshStandardMaterial {...b} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*1.1, h*0.1, 0]} rotation={[0, 0, s*0.3]} castShadow>
              <boxGeometry args={[r*0.9, h*0.04, r*1.2]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.15, r*0.8]} castShadow>
            <coneGeometry args={[r*0.2, h*0.3, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`horn${i}`} position={[s*r*0.15, h*0.3, r*0.7]} rotation={[-0.3, 0, s*0.3]} castShadow>
              <coneGeometry args={[r*0.05, h*0.2, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "elemental":
      return (
        <group>
          <mesh castShadow><icosahedronGeometry args={[r*0.7, 0]} /><meshStandardMaterial {...b} /></mesh>
          {[0,1,2].map(i => {
            const ang = (i / 3) * PI * 2;
            return (
              <mesh key={i} position={[Math.cos(ang)*r*0.8, h*0.15*(i-1), Math.sin(ang)*r*0.8]} castShadow>
                <sphereGeometry args={[r*0.18, 6, 5]} /><meshStandardMaterial {...a} />
              </mesh>
            );
          })}
          <mesh position={[0, h*0.35, 0]} rotation={[0, PI/4, 0]} castShadow>
            <coneGeometry args={[r*0.15, h*0.25, 4]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "fey":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.35, r*0.5, h*0.65, 8]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.45, 0]} castShadow><sphereGeometry args={[r*0.28, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.2, h*0.65, 0]} rotation={[0, 0, s*0.3]} castShadow>
              <coneGeometry args={[r*0.05, h*0.3, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          {[1, -1].map((s, i) => (
            <mesh key={`leaf${i}`} position={[s*r*0.15, h*0.75, -r*0.1]} rotation={[-0.2, 0, s*0.5]} castShadow>
              <coneGeometry args={[r*0.04, h*0.2, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "fiend":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.7, r*0.9, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.4, 0]} castShadow><sphereGeometry args={[r*0.38, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.25, h*0.65, 0]} rotation={[0, 0, s*0.4]} castShadow>
              <coneGeometry args={[r*0.06, h*0.3, 5]} />
              <meshStandardMaterial {...specialMatProps("#8b0000", 0.4)} />
            </mesh>
          ))}
          <mesh position={[0, -h*0.1, -r*0.7]} rotation={[0.5, 0, 0]} castShadow>
            <cylinderGeometry args={[r*0.04, r*0.02, r*0.8, 5]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "giant":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.8, r*1.0, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.42, 0]} castShadow><sphereGeometry args={[r*0.45, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
          <mesh position={[0, h*0.55, 0]} castShadow>
            <boxGeometry args={[r*1.0, h*0.12, r*0.6]} /><meshStandardMaterial {...rm} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.75, h*0.05, 0]} castShadow>
              <cylinderGeometry args={[r*0.18, r*0.2, h*0.55, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "monstrosity":
      return (
        <group>
          <mesh position={[0, h*0.05, 0]} castShadow>
            <boxGeometry args={[r*1.6, h*0.4, r*1.3]} /><meshStandardMaterial {...b} />
          </mesh>
          {[-1, 0, 1].map(i => (
            <mesh key={i} position={[i*r*0.4, h*0.35, r*0.55]} rotation={[-0.3, 0, 0]} castShadow>
              <coneGeometry args={[r*0.15, h*0.28, 6]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
          {[[-1,-1],[1,-1],[-1,1],[1,1]].map(([lx, lz], i) => (
            <mesh key={`l${i}`} position={[lx*r*0.6, -h*0.22, lz*r*0.45]} castShadow>
              <cylinderGeometry args={[r*0.08, r*0.08, h*0.25, 5]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "ooze":
      return (
        <group>
          <mesh castShadow>
            <sphereGeometry args={[r*0.9, 12, 8]} />
            <meshStandardMaterial {...ghostMatProps(color, selected)} />
          </mesh>
          <mesh position={[0, -h*0.2, 0]} castShadow>
            <cylinderGeometry args={[r*1.1, r*1.1, h*0.12, 16]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.4)} />
          </mesh>
          <mesh position={[r*0.3, h*0.15, r*0.2]}>
            <sphereGeometry args={[r*0.12, 6, 4]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.8)} />
          </mesh>
        </group>
      );

    case "plant":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.2, r*0.35, h*0.6, 8]} />
            <meshStandardMaterial {...specialMatProps("#5c3a1e", 0.2)} />
          </mesh>
          <mesh position={[0, h*0.35, 0]} castShadow>
            <sphereGeometry args={[r*0.7, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.25, h*0.55, 0]} rotation={[0, 0, s*0.3]} castShadow>
              <coneGeometry args={[r*0.15, h*0.25, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
          {[0,1,2].map(i => {
            const ang = (i / 3) * PI * 2 + 0.4;
            return (
              <mesh key={`b${i}`} position={[Math.cos(ang)*r*0.4, h*0.15, Math.sin(ang)*r*0.4]} castShadow>
                <sphereGeometry args={[r*0.3, 8, 6]} /><meshStandardMaterial {...b} />
              </mesh>
            );
          })}
        </group>
      );

    case "undead":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.3, r*0.4, h*0.55, 8]} />
            <meshStandardMaterial {...specialMatProps("#d4c9a8", 0.2)} />
          </mesh>
          {[0,1,2].map(i => (
            <mesh key={i} position={[0, h*(0.05 + i*0.12), 0]} rotation={[PI/2, 0, 0]}>
              <torusGeometry args={[r*0.32, r*0.03, 4, 10]} />
              <meshStandardMaterial {...specialMatProps("#d4c9a8", 0.15)} />
            </mesh>
          ))}
          <mesh position={[0, h*0.45, 0]} castShadow>
            <sphereGeometry args={[r*0.3, 10, 8]} />
            <meshStandardMaterial {...specialMatProps("#d4c9a8", selected ? 0.6 : 0.3)} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`eye${i}`} position={[s*r*0.1, h*0.48, r*0.15]}>
              <sphereGeometry args={[r*0.06, 6, 5]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
            </mesh>
          ))}
        </group>
      );

    default:
      return null;
  }
}
