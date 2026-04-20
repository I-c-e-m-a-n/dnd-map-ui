/**
 * Shape geometry: Utility Tokens (markers, summons, hazards, etc.).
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

export function renderUtility(shape: TokenShape, p: CrestProps): ReactElement | null {
  const { r, h, color, selected } = p;
  const b = B(p), rm = R(p), a = A(p);

  switch (shape) {
    case "pc_marker":
      return (
        <group>
          {/* Tall heroic pillar with shield crest */}
          <mesh castShadow>
            <cylinderGeometry args={[r*0.5, r*0.7, h*0.7, 12]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Shield emblem */}
          <mesh position={[0, h*0.15, r*0.52]} castShadow>
            <boxGeometry args={[r*0.35, h*0.25, r*0.06]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Star on top */}
          <mesh position={[0, h*0.45, 0]} castShadow>
            <octahedronGeometry args={[r*0.2, 0]} /><meshStandardMaterial {...a} />
          </mesh>
        </group>
      );

    case "npc_marker":
      return (
        <group>
          {/* Simpler pillar, diamond top */}
          <mesh castShadow>
            <cylinderGeometry args={[r*0.45, r*0.6, h*0.6, 10]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Diamond indicator */}
          <mesh position={[0, h*0.4, 0]} rotation={[0, PI/4, 0]} castShadow>
            <boxGeometry args={[r*0.25, r*0.25, r*0.25]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Band */}
          <mesh position={[0, h*0.1, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.5, r*0.03, 5, 12]} /><meshStandardMaterial {...rm} />
          </mesh>
        </group>
      );

    case "summon_minion":
      return (
        <group>
          {/* Small upward triangle + box base — summoned creature */}
          <mesh castShadow>
            <boxGeometry args={[r*0.9, h*0.3, r*0.9]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.35, 0]} castShadow>
            <coneGeometry args={[r*0.5, h*0.4, 6]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Glow ring at base */}
          <mesh position={[0, -h*0.1, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.6, r*0.04, 5, 12]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
          </mesh>
        </group>
      );

    case "familiar":
      return (
        <group>
          {/* Tiny floating orb with sparkle ring */}
          <mesh castShadow>
            <sphereGeometry args={[r*0.4, 10, 8]} /><meshStandardMaterial {...b} />
          </mesh>
          <mesh position={[0, h*0.1, 0]} rotation={[PI/3, 0, 0]}>
            <torusGeometry args={[r*0.55, r*0.025, 5, 12]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[0, -h*0.1, 0]} rotation={[-PI/3, PI/4, 0]}>
            <torusGeometry args={[r*0.5, r*0.02, 5, 12]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.3} />
          </mesh>
        </group>
      );

    case "mount_vehicle":
      return (
        <group>
          {/* Wide platform body */}
          <mesh castShadow>
            <boxGeometry args={[r*1.6, h*0.3, r*1.0]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Seat / cabin hump */}
          <mesh position={[0, h*0.25, 0]} castShadow>
            <boxGeometry args={[r*0.8, h*0.2, r*0.6]} /><meshStandardMaterial {...rm} />
          </mesh>
          {/* Wheels / rollers */}
          {[[-1,-1],[-1,1],[1,-1],[1,1]].map(([lx, lz], i) => (
            <mesh key={i} position={[lx*r*0.65, -h*0.22, lz*r*0.4]} rotation={[0, 0, PI/2]} castShadow>
              <cylinderGeometry args={[r*0.12, r*0.12, r*0.08, 8]} /><meshStandardMaterial {...rm} />
            </mesh>
          ))}
        </group>
      );

    case "boss_legendary":
      return (
        <group>
          {/* Large imposing base */}
          <mesh castShadow>
            <cylinderGeometry args={[r*0.8, r*1.0, h*0.5, 12]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Crown / star crest */}
          <mesh position={[0, h*0.45, 0]} castShadow>
            <octahedronGeometry args={[r*0.3, 0]} /><meshStandardMaterial {...a} />
          </mesh>
          {/* Radiant spikes */}
          {[0, 1, 2, 3, 4, 5].map(i => {
            const ang = (i / 6) * PI * 2;
            return (
              <mesh key={i} position={[Math.cos(ang)*r*0.7, h*0.35, Math.sin(ang)*r*0.7]} rotation={[0, ang, 0]} castShadow>
                <coneGeometry args={[r*0.06, h*0.2, 4]} />
                <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
              </mesh>
            );
          })}
          {/* Base glow ring */}
          <mesh position={[0, -h*0.2, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*1.05, r*0.04, 5, 16]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
        </group>
      );

    case "objective_loot":
      return (
        <group>
          {/* Treasure chest shape */}
          <mesh castShadow>
            <boxGeometry args={[r*1.0, h*0.35, r*0.7]} /><meshStandardMaterial {...b} />
          </mesh>
          {/* Lid (half-cylinder approximation) */}
          <mesh position={[0, h*0.25, 0]} castShadow>
            <cylinderGeometry args={[r*0.5, r*0.5, r*1.0, 8, 1, false, 0, PI]} />
            <meshStandardMaterial {...rm} />
          </mesh>
          {/* Lock / latch */}
          <mesh position={[0, h*0.15, r*0.36]} castShadow>
            <boxGeometry args={[r*0.12, h*0.1, r*0.04]} />
            <meshStandardMaterial {...specialMatProps("#fbbf24", 0.5)} />
          </mesh>
        </group>
      );

    case "trap_hazard":
      return (
        <group>
          {/* Warning triangle */}
          <mesh castShadow>
            <coneGeometry args={[r*0.8, h*0.7, 3]} />
            <meshStandardMaterial {...specialMatProps("#dc2626", selected ? 0.6 : 0.3)} />
          </mesh>
          {/* Exclamation mark center */}
          <mesh position={[0, h*0.1, r*0.3]} castShadow>
            <boxGeometry args={[r*0.08, h*0.25, r*0.04]} />
            <meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.6} />
          </mesh>
          <mesh position={[0, -h*0.1, r*0.3]} castShadow>
            <sphereGeometry args={[r*0.05, 6, 4]} />
            <meshStandardMaterial color="#fff" emissive="#fff" emissiveIntensity={0.6} />
          </mesh>
        </group>
      );

    case "portal_pad":
      return (
        <group>
          {/* Concentric rings floating */}
          <mesh position={[0, h*0.05, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.7, r*0.06, 6, 16]} />
            <meshStandardMaterial {...ghostMatProps(color, selected)} />
          </mesh>
          <mesh position={[0, h*0.15, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.45, r*0.04, 6, 12]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.7)} />
          </mesh>
          <mesh position={[0, h*0.25, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.2, r*0.03, 6, 10]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.8)} />
          </mesh>
          {/* Central spark */}
          <mesh position={[0, h*0.3, 0]}>
            <sphereGeometry args={[r*0.1, 8, 6]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} />
          </mesh>
        </group>
      );

    case "spawn_point":
      return (
        <group>
          {/* Cross / target reticle flat on ground */}
          <mesh position={[0, h*0.02, 0]} rotation={[PI/2, 0, 0]}>
            <torusGeometry args={[r*0.6, r*0.04, 5, 16]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
          </mesh>
          {/* Cross bars */}
          <mesh position={[0, h*0.02, 0]}>
            <boxGeometry args={[r*1.4, h*0.02, r*0.06]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
          </mesh>
          <mesh position={[0, h*0.02, 0]}>
            <boxGeometry args={[r*0.06, h*0.02, r*1.4]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
          </mesh>
          {/* Upward beacon */}
          <mesh position={[0, h*0.35, 0]} castShadow>
            <coneGeometry args={[r*0.15, h*0.4, 6]} />
            <meshStandardMaterial {...ghostMatProps(color, selected, 0.5)} />
          </mesh>
        </group>
      );

    default:
      return null;
  }
}
