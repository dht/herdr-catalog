// Standalone smoke harness for the exact native pane linked by the Rust client.
#import <AppKit/AppKit.h>
void herdr_web_place(void *, const char *, double, double, double, double, unsigned char);
void herdr_web_sync(void *, const char *, const char *const *, size_t);

@interface Preview : NSObject <NSApplicationDelegate, NSWindowDelegate>
@property(strong) NSWindow *window;
@property unsigned char kind;
@end

@implementation Preview
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    NSMenu *menu = [NSMenu new];
    NSMenuItem *appItem = [menu addItemWithTitle:@"Preview" action:nil keyEquivalent:@""];
    NSMenu *app = [[NSMenu alloc] initWithTitle:@"Preview"];
    [app addItemWithTitle:@"Quit WebKit Pane Preview" action:@selector(terminate:) keyEquivalent:@"q"];
    [appItem setSubmenu:app];
    NSMenu *edit = [[NSMenu alloc] initWithTitle:@"Edit"];
    [edit addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    [[menu addItemWithTitle:@"Edit" action:nil keyEquivalent:@""] setSubmenu:edit];
    NSMenu *panes = [[NSMenu alloc] initWithTitle:@"Preview"];
    NSArray *titles = @[@"WebKit", @"Godot", @"Unity", @"Scenes", @"Company", @"Gantt"];
    for (NSUInteger i = 0; i < titles.count; ++i) {
        NSMenuItem *item = [panes addItemWithTitle:titles[i] action:@selector(showPane:)
                                     keyEquivalent:[NSString stringWithFormat:@"%lu", i+1]];
        item.target = self;
        item.tag = i;
    }
    [[menu addItemWithTitle:@"Preview" action:nil keyEquivalent:@""] setSubmenu:panes];
    NSApp.mainMenu = menu;
    self.kind = [NSProcessInfo.processInfo.arguments containsObject:@"--godot"] ? 1 : 0;
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1080,740)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.releasedWhenClosed = NO;
    self.window.title = @"WebKit Pane Preview";
    self.window.contentMinSize = NSMakeSize(450,240);
    self.window.delegate = self;
    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [self windowDidResize:note];
    [NSApp activate];
}
- (void)showPane:(NSMenuItem *)item {
    if (self.kind == item.tag) return;
    herdr_web_sync((__bridge void *)self.window.contentView,NULL,NULL,0);
    self.kind = (unsigned char)item.tag;
    self.window.title = [@"WebKit Pane Preview — " stringByAppendingString:item.title];
    [self placePane];
}
- (void)windowDidResize:(NSNotification *)notification { [self placePane]; }
- (void)placePane {
    NSView *view = self.window.contentView;
    herdr_web_place((__bridge void *)view,"preview",0,0,NSWidth(view.bounds),NSHeight(view.bounds), self.kind);
}
- (void)windowWillClose:(NSNotification *)notification {
    herdr_web_sync((__bridge void *)self.window.contentView,NULL,NULL,0);
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
@end
int main(void) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        __attribute__((objc_precise_lifetime)) Preview *delegate = [Preview new];
        app.delegate = delegate;
        [app run];
    }
    return 0;
}
