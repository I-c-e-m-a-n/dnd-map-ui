/**
 * Shape geometry: Primitives + Humanoid variants.
 * Returns JSX.Element | null — null means "not my shape".
 */
import type { ReactElement } from "react";
import type { TokenShape } from "../../store/map3dStore.js";
import type { CrestProps } from "./tokenMeshFactory.js";
import { baseMatProps, rimMatProps, accentMatProps, specialMatProps } from "./materials.js";

function B(p: CrestProps) { return baseMatProps(p.color, p.selected); }
function R(p: CrestProps) { return rimMatProps(p.color, p.selected); }
function A(p: CrestProps) { return accentMatProps(p.color, p.selected); }
const PI = Math.PI;

export function renderPrimitive(shape: TokenShape, p: CrestProps): ReactElement | null {
  const { r, h } = p;
  const b = B(p), rm = R(p), a = A(p);

  switch (shape) {
    case "cylinder":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.85, r*0.95, h*0.75, 16]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.38, 0]} castShadow>
            <sphereGeometry args={[r*0.85, 12, 6, 0, PI*2, 0, PI*0.5]} /><meshStandardMaterial {...a} />
          </mesh>
          <mesh position={[0, h*0.05, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.91, r*0.03, 6, 20]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "cube":
      return (
        <group>
          <mesh castShadow><boxGeometry args={[r*1.5, h*0.8, r*1.5]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.41, 0]} castShadow>
            <boxGeometry args={[r*1.28, h*0.04, r*1.28]} /><meshStandardMaterial {...a} />
          </mesh>
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([fx, fz], i) => (
            <mesh key={i} position={[fx*r*0.72, 0, fz*r*0.72]} castShadow>
              <boxGeometry args={[r*0.03, h*0.7, r*0.03]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "humanoid":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.6, r*0.75, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[r*0.55, h*0.15, 0]} castShadow><sphereGeometry args={[r*0.18, 8, 6]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[-r*0.55, h*0.15, 0]} castShadow><sphereGeometry args={[r*0.18, 8, 6]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[0, h*0.42, 0]} castShadow><sphereGeometry args={[r*0.35, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
        </group>
      );

    case "biped":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.5, r*0.65, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.4, 0]} castShadow><sphereGeometry args={[r*0.3, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
        </group>
      );

    case "armored":
      return (
        <group>
          <mesh castShadow><boxGeometry args={[r*1.3, h*0.55, r*0.9]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[r*0.65, h*0.2, 0]} castShadow><boxGeometry args={[r*0.35, h*0.15, r*0.4]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[-r*0.65, h*0.2, 0]} castShadow><boxGeometry args={[r*0.35, h*0.15, r*0.4]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[0, h*0.42, 0]} castShadow><boxGeometry args={[r*0.5, h*0.22, r*0.45]} /><meshStandardMaterial {...a} /></mesh>
          <mesh position={[0, h*0.42, r*0.23]}>
            <boxGeometry args={[r*0.4, h*0.04, r*0.02]} />
            <meshStandardMaterial color="#111" emissive="#000" emissiveIntensity={0} />
          </mesh>
        </group>
      );

    case "robed":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.35, r*0.9, h*0.7, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.4, 0]} castShadow>
            <sphereGeometry args={[r*0.32, 8, 8, 0, PI*2, 0, PI*0.6]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "archer":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.5, r*0.7, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.4, 0]} castShadow><sphereGeometry args={[r*0.3, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
          <mesh position={[-r*0.45, h*0.15, -r*0.15]} rotation={[0.2, 0, -0.15]} castShadow>
            <boxGeometry args={[r*0.08, h*0.5, r*0.12]} /><meshStandardMaterial {...rm} />
          </mesh>
          <mesh position={[r*0.3, h*0.1, r*0.3]} rotation={[0, 0.3, 0.8]} castShadow>
            <cylinderGeometry args={[r*0.02, r*0.02, h*0.6, 4]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "assassin":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.45, r*0.65, h*0.5, 8]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[0, h*0.35, 0]} castShadow><coneGeometry args={[r*0.35, h*0.3, 6]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[r*0.35, 0, r*0.2]} rotation={[0, 0.5, 0]} castShadow>
            <boxGeometry args={[r*0.06, h*0.35, r*0.15]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "brute":
      return (
        <group>
          <mesh castShadow><cylinderGeometry args={[r*0.85, r*1.0, h*0.55, 10]} /><meshStandardMaterial {...b} /></mesh>
          <mesh position={[r*0.7, h*0.1, 0]} castShadow><boxGeometry args={[r*0.25, h*0.45, r*0.3]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[-r*0.7, h*0.1, 0]} castShadow><boxGeometry args={[r*0.25, h*0.45, r*0.3]} /><meshStandardMaterial {...rm} /></mesh>
          <mesh position={[0, h*0.42, 0]} castShadow><sphereGeometry args={[r*0.4, 10, 8]} /><meshStandardMaterial {...a} /></mesh>
        </group>
      );

    default:
      return null;
  }
}
