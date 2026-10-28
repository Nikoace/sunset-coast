import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import { carModel, setCarSkin } from '../src/world/models';

describe('route vehicle skins', () => {
  it('changes paint and luggage with the route without rebuilding the car or changing the coffee van', () => {
    const car = carModel(),
      coffee = carModel('#b9c7a8');
    const body = car.userData.body,
      wheels = car.userData.wheels;
    const paint = car.userData.paint as MeshPhysicalMaterial;
    const coffeePaint = coffee.userData.paint as MeshPhysicalMaterial;
    const coffeeColor = coffeePaint.color.getHex();

    setCarSkin(car, 'coast');
    const coastColor = paint.color.getHex();
    expect(car.getObjectByName('Coastal luggage')?.visible).toBe(true);
    expect(car.getObjectByName('Lakeside luggage')?.visible).toBe(false);

    setCarSkin(car, 'lake');
    expect(paint.color.getHex()).not.toBe(coastColor);
    expect(car.getObjectByName('Coastal luggage')?.visible).toBe(false);
    expect(car.getObjectByName('Lakeside luggage')?.visible).toBe(true);
    expect(car.userData.body).toBe(body);
    expect(car.userData.wheels).toBe(wheels);
    expect(coffeePaint.color.getHex()).toBe(coffeeColor);

    setCarSkin(car, 'coast');
    expect(paint.color.getHex()).toBe(coastColor);
    expect(car.getObjectByName('Coastal luggage')?.visible).toBe(true);
    expect(car.getObjectByName('Lakeside luggage')?.visible).toBe(false);
  });
});
