/**
 * Token Mesh Factory — dispatch + BasePuck.
 * Shape geometry split across shapesPrimitive, shapesCreature, shapesAnimal, shapesBody, shapesUtility.
 */
import type { TokenShape } from "../../store/map3dStore.js";
import { rimMatProps, PUCK_HEIGHT_FRAC, PUCK_RADIUS_MULT } from "./materials.js";
import { renderPrimitive } from "./shapesPrimitive.js";
import { renderCreature } from "./shapesCreature.js";
import { renderAnimal } from "./shapesAnimal.js";
import { renderBody } from "./shapesBody.js";
import { renderUtility } from "./shapesUtility.js";

export interface CrestProps {
  r: number;
  h: number;
  color: string;
  selected: boolean;
}

export function BasePuck({ r, h, color, selected }: CrestProps) {
  const pR = r * PUCK_RADIUS_MULT;
  const pH = h * PUCK_HEIGHT_FRAC;
  const mat = rimMatProps(color, selected);
  return (
    <group position={[0, -h * 0.5 + pH * 0.5, 0]}>
      <mesh castShadow>
        <cylinderGeometry args={[pR, pR * 1.02, pH, 24]} />
        <meshStandardMaterial {...mat} />
      </mesh>
      <mesh position={[0, pH * 0.3, pR * 0.85]} castShadow>
        <coneGeometry args={[pR * 0.12, pH * 1.5, 3]} />
        <meshStandardMaterial
          color={selected ? "#60a5fa" : "#ffffff"}
          emissive={selected ? "#60a5fa" : "#ffffff"}
          emissiveIntensity={selected ? 0.8 : 0.4}
        />
      </mesh>
    </group>
  );
}

export function TokenCrest({ shape, r, h, color, selected }: CrestProps & { shape: TokenShape }) {
  const p: CrestProps = { r, h, color, selected };
  return renderPrimitive(shape, p)
    ?? renderCreature(shape, p)
    ?? renderAnimal(shape, p)
    ?? renderBody(shape, p)
    ?? renderUtility(shape, p)
    ?? renderPrimitive("cylinder", p)!;
}
