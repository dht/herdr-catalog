#import "WebPane.m"
#include <assert.h>
int main(void) {
    @autoreleasepool {
        for (NSString *s in @[@"http://127.0.0.1:5173/",@"https://localhost/",@"http://[::1]:3000/x"])
            assert(localPage([NSURL URLWithString:s]));
        for (NSString *s in @[@"file:///etc/hosts",@"javascript:alert(1)",@"https://localhost.test/",@"http://localhost@attacker.invalid/",@"http://user@localhost/",@"http://localhost:65536/"])
            assert(!localPage([NSURL URLWithString:s]));
        assert([pageOrigin([NSURL URLWithString:@"http://localhost/"]) isEqual:@"http://localhost:80"]);
        assert(![pageOrigin([NSURL URLWithString:@"http://localhost:3000/"]) isEqual:@"http://localhost:80"]);
        assert([clayPage(CompanyPane) isEqual:@"http://127.0.0.1:5186/?view=company"]);
        assert([clayPage(WebPane) isEqual:@"http://localhost:5173/?view=scenes"]);
        assert([clayPage(GanttPane) isEqual:@"http://127.0.0.1:5186/?view=gantt"]);
        assert([clayPage(SQLitePane) isEqual:@"http://127.0.0.1:5186/?view=sqlite"]);
        assert([clayPage(ScenesPane) isEqual:@"http://127.0.0.1:5186/?view=scenes"]);
        assert([clayPage(7) isEqual:@"http://127.0.0.1:5186/studio/post#short-post"]);
        assert([clayPage(21) isEqual:@"http://127.0.0.1:5186/studio/character#turnaround"]);
        assert([fpsLabel(@0) isEqual:@"Render 0 FPS"]);
        assert([fpsLabel(@59.75) isEqual:@"Render 60 FPS"]);
        assert([fpsLabel(@(-31)) isEqual:@"Web 30 FPS"]);
        assert([fpsLabel(nil) isEqual:@"— FPS"]);
        assert(libraryID(@"pr-reviewer"));
        assert(libraryID(@"role-42"));
        for (NSString *id in @[@"", @"../agent", @"agent\n", @"9agent", @"a'b", @"A", [@"x" stringByPaddingToLength:49 withString:@"a" startingAtIndex:0]])
            assert(!libraryID(id));
        NSPoint unit;
        NSRect viewport = NSMakeRect(8, 12, 800, 400);
        assert(viewportPoint(viewport, YES, NSMakePoint(208, 312), &unit));
        assert(unit.x == .25 && unit.y == .75);
        assert(viewportPoint(viewport, NO, NSMakePoint(208, 312), &unit));
        assert(unit.x == .25 && unit.y == .25);
        assert(!viewportPoint(viewport, YES, NSMakePoint(812, 312), &unit));
        assert(!viewportPoint(NSZeroRect, NO, NSZeroPoint, &unit));
        puts("WebKit navigation, FPS and library drag coordinates passed");
    }
}
