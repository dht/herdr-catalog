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
        assert([clayPage(ScenesPane) isEqual:@"http://127.0.0.1:5186/?view=scenes"]);
        assert([fpsLabel(@0) isEqual:@"Render 0 FPS"]);
        assert([fpsLabel(@59.75) isEqual:@"Render 60 FPS"]);
        assert([fpsLabel(@(-31)) isEqual:@"Web 30 FPS"]);
        assert([fpsLabel(nil) isEqual:@"— FPS"]);
        puts("WebKit navigation policy and FPS labels passed");
    }
}
