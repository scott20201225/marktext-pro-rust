cmd_Release/ssh-wrapper := c++ -Wl,-search_paths_first -mmacosx-version-min=13.5 -arch arm64 -L./Release  -o "Release/ssh-wrapper" ./Release/obj.target/ssh-wrapper/src/ssh-wrapper.o 
