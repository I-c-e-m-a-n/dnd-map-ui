/**
 * Shape geometry: Animals (quadruped, bird, serpent, canine, feline, etc.).
 * Returns JSX.Element | null.
 */
import type { ReactElement } from "react";
import type { TokenShape } from "../../store/map3dStore.js";
import type { CrestProps } from "./tokenMeshFactory.js";
import { baseMatProps, rimMatProps, accentMatProps } from "./materials.js";

function B(p: CrestProps) { return baseMatProps(p.color, p.selected); }
function R(p: CrestProps) { return rimMatProps(p.color, p.selected); }
function A(p: CrestProps) { return accentMatProps(p.color, p.selected); }
const PI = Math.PI;

export function renderAnimal(shape: TokenShape, p: CrestProps): ReactElement | null {
  const { r, h } = p;
  const b = B(p), rm = R(p), a = A(p);

  switch (shape) {
    case "quadruped":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <boxGeometry args={[r*1.2, h*0.4, r*1.8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.4, -h*0.25, lz*r*0.6]} castShadow>
              <cylinderGeometry args={[r*0.1, r*0.1, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.25, r*1.0]} castShadow>
            <sphereGeometry args={[r*0.28, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "bird":
      return (
        <group>
          <mesh castShadow><sphereGeometry args={[r*0.6, 10, 8]} /><meshStandardMaterial {...b} /></mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.7, h*0.05, 0]} rotation={[0, 0, s*0.4]} castShadow>
              <boxGeometry args={[r*0.8, h*0.03, r*0.5]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, r*0.15, r*0.6]} castShadow>
            <coneGeometry args={[r*0.08, r*0.3, 4]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "serpent":
      return (
        <group rotation={[PI/2, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.35, r*0.4, h*1.2, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.65, 0]} castShadow>
            <sphereGeometry args={[r*0.38, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "canine":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <boxGeometry args={[r*1.0, h*0.4, r*1.6]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.35, -h*0.25, lz*r*0.55]} castShadow>
              <cylinderGeometry args={[r*0.08, r*0.08, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.25, r*0.85]} castShadow>
            <coneGeometry args={[r*0.15, r*0.35, 5]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`e${i}`} position={[s*r*0.2, h*0.35, r*0.6]} rotation={[-0.3, 0, s*0.2]} castShadow>
              <coneGeometry args={[r*0.08, h*0.15, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "feline":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <cylinderGeometry args={[r*0.45, r*0.5, h*0.35, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.3, -h*0.2, lz*r*0.45]} castShadow>
              <cylinderGeometry args={[r*0.07, r*0.07, h*0.25, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.25, r*0.6]} castShadow>
            <sphereGeometry args={[r*0.22, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`e${i}`} position={[s*r*0.12, h*0.35, r*0.5]} castShadow>
              <sphereGeometry args={[r*0.07, 6, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "ursine":
      return (
        <group>
          <mesh position={[0, h*0.05, 0]} castShadow>
            <boxGeometry args={[r*1.4, h*0.5, r*1.6]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.5, -h*0.28, lz*r*0.55]} castShadow>
              <cylinderGeometry args={[r*0.14, r*0.14, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.3, r*0.85]} castShadow>
            <sphereGeometry args={[r*0.35, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`e${i}`} position={[s*r*0.2, h*0.42, r*0.7]} castShadow>
              <sphereGeometry args={[r*0.1, 6, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "equine":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <boxGeometry args={[r*0.9, h*0.4, r*2.0]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.3, -h*0.28, lz*r*0.7]} castShadow>
              <cylinderGeometry args={[r*0.08, r*0.08, h*0.35, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.25, r*1.1]} castShadow>
            <cylinderGeometry args={[r*0.18, r*0.12, h*0.45, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          <mesh position={[0, h*0.45, r*0.95]} rotation={[-0.3, 0, 0]} castShadow>
            <boxGeometry args={[r*0.08, h*0.25, r*0.08]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "bovine":
      return (
        <group>
          <mesh position={[0, h*0.1, 0]} castShadow>
            <boxGeometry args={[r*1.4, h*0.5, r*1.8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.5, -h*0.28, lz*r*0.6]} castShadow>
              <cylinderGeometry args={[r*0.12, r*0.12, h*0.3, 6]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          <mesh position={[0, h*0.3, r*0.95]} castShadow>
            <sphereGeometry args={[r*0.35, 8, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={`horn${i}`} position={[s*r*0.25, h*0.45, r*0.8]} rotation={[-0.3, 0, s*0.5]} castShadow>
              <coneGeometry args={[r*0.05, h*0.25, 4]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "simian":
      return (
        <group>
          <mesh castShadow>
            <cylinderGeometry args={[r*0.65, r*0.75, h*0.5, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.4, 0]} castShadow>
            <sphereGeometry args={[r*0.38, 10, 8]} /><meshStandardMaterial {...a} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.65, h*0.05, 0]} castShadow>
              <cylinderGeometry args={[r*0.1, r*0.08, h*0.55, 5]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
          {[1, -1].map((s, i) => (
            <mesh key={`ear${i}`} position={[s*r*0.35, h*0.45, 0]} castShadow>
              <sphereGeometry args={[r*0.08, 6, 4]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
        </group>
      );

    case "rodent":
      return (
        <group>
          <mesh castShadow>
            <sphereGeometry args={[r*0.5, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          {[1, -1].map((s, i) => (
            <mesh key={i} position={[s*r*0.25, h*0.25, r*0.3]} castShadow>
              <sphereGeometry args={[r*0.15, 6, 5]} /><meshStandardMaterial {...a} />
            </mesh>
          ))}
          <mesh position={[0, 0, r*0.5]} castShadow>
            <coneGeometry args={[r*0.06, r*0.2, 4]} /><meshStandardMaterial {...a} />
          </mesh>
          <mesh position={[0, -h*0.05, -r*0.5]} rotation={[-0.5, 0, 0]} castShadow>
            <cylinderGeometry args={[r*0.03, r*0.02, r*0.5, 4]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    default:
      return null;
  }
}
