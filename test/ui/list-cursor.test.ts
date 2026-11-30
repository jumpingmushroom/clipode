import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { useListCursor } from "../../src/ui/list-cursor.ts"

test("after the list shrinks under the cursor, the first move up moves", () => {
  createRoot((dispose) => {
    const [count, setCount] = createSignal(5)
    const scrolled: string[] = []
    const cursor = useListCursor(count, (i) => `row-${i}`, () => ({ scrollChildIntoView: (id: string) => scrolled.push(id) }) as never)
    cursor.move(10)
    expect(cursor.index()).toBe(4)
    setCount(2) // the last rows were dismissed
    expect(cursor.index()).toBe(1)
    cursor.move(-1)
    expect(cursor.index()).toBe(0)
    expect(scrolled).toEqual(["row-4", "row-0"])
    setCount(0)
    cursor.move(1)
    expect(cursor.index()).toBe(0)
    dispose()
  })
})
